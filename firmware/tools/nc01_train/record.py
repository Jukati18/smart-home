#!/usr/bin/env python3
"""NC-01 (Tùng): thu âm dữ liệu train bằng mic INMP441 qua ESP32-S3 (Bước 2 trong plan NC-01).

Trước khi chạy: nạp firmware/tools/recorder/recorder.ino lên board, cắm cổng USB gốc.

Cách dùng (trong thư mục firmware/tools/nc01_train, đã kích hoạt .venv):
  python record.py --speaker tung                        # đọc lần lượt cả kịch bản, tự bỏ qua mẫu đã thu
  python record.py --speaker tung --label bat_den        # chỉ một nhãn
  python record.py --speaker tung --start 36 --end 70    # một khoảng STT
  python record.py --continuous --name talk_01 --minutes 5
  python record.py --speaker thu --port fake             # chạy thử KHÔNG cần board (âm thanh giả, lưu vào thư mục tạm)

Mỗi mẫu được lưu NGUYÊN 2 giây (không cắt): voice_data/<nhãn>/<nhãn>.<người nói>.<STT>.wav.
dataset.py sẽ cắt cửa sổ 1 s và dịch thời gian ±250 ms trong khoảng 2 s này (plan mục 2.3),
nên giữ phần âm thanh thật hai bên thay vì phải chèn số 0.
"""

import argparse
import re
import struct
import subprocess
import sys
import tempfile
import time
import unicodedata
import wave
from pathlib import Path

import numpy as np

SAMPLE_RATE = 16000
MIC_SHIFT = 14                       # phải khớp recorder.ino / firmware chính
CLIP_SAMPLES = 2 * SAMPLE_RATE       # recorder.ino thu 2 s
LABELS = ("bat_den", "tat_den", "doi_mau", "unknown", "noise")
COMMAND_LABELS = ("bat_den", "tat_den", "doi_mau")
EXPECTED_COUNT = {"bat_den": 35, "tat_den": 35, "doi_mau": 35, "unknown": 36, "noise": 19}

REPO = Path(__file__).resolve().parents[3]
DEFAULT_SCRIPT = REPO / "kich_ban_thu_am_NC-01.md"
DEFAULT_OUT = REPO / "voice_data"


# ---------------------------------------------------------------- kịch bản

def load_script(path):
    """Đọc phần I của kịch bản markdown -> {STT: {label, group, desc}}. Kịch bản là nguồn duy nhất, không chép tay."""
    text = unicodedata.normalize("NFC", path.read_text(encoding="utf-8"))
    items, label, group, header = {}, None, "", []
    in_code = False
    for line in text.splitlines():
        if line.startswith("```"):                     # bỏ qua khối lệnh mẫu: comment "# ..." trong đó không phải tiêu đề
            in_code = not in_code
            continue
        if in_code:
            continue
        if line.startswith("# Phần II"):
            break
        m = re.match(r"^##\s+Nhóm\s+\d+:\s+Nhãn\s+`(\w+)`", line)
        if m:
            label, group = m.group(1), ""
            continue
        m = re.match(r"^###\s+(.*)", line)
        if m:
            group = m.group(1).strip()
            continue
        if label is None or not line.startswith("|"):
            continue
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if cells[0] == "STT":
            header = cells
            continue
        m = re.fullmatch(r"(\d+)(?:\s*[–-]\s*(\d+))?", cells[0])
        if not m:
            continue
        first, last = int(m.group(1)), int(m.group(2) or m.group(1))
        n = last - first + 1
        # Một dòng có thể gom nhiều câu khác nhau, ví dụ "Bật quạt" / "Bật nhạc" / "Bật máy lạnh" cho STT 106-108:
        # tách ra để mỗi STT hiện đúng một câu cần nói.
        content = cells[-1]
        parts = re.findall(r'"([^"]+)"', content)
        if len(parts) != n:
            parts = [p.strip() for p in re.split(r",\s*|\s+/\s+", content) if p.strip()]
        for i, stt in enumerate(range(first, last + 1)):
            cols = cells[2:-1] if len(cells) > 3 else []
            names = header[2:-1] if len(header) == len(cells) else [""] * len(cols)
            info = [f"{h}: {v}" if h else v for h, v in zip(names, cols)]
            if len(parts) == n and n > 1:
                part = re.sub(r"^hoặc\s+", "", parts[i])
                # noise: không nói gì, chỉ tạo âm thanh; các nhãn khác: đọc đúng câu
                info.append(f"Tạo âm thanh: {part}" if label == "noise" else f'Nói: "{part}"')
            else:
                info.append(content)
            desc = " | ".join(info).replace("**", "")
            items[stt] = {"stt": stt, "label": label, "group": group, "desc": desc}
    return items


def check_script(items):
    counts = {lab: sum(1 for it in items.values() if it["label"] == lab) for lab in LABELS}
    if counts != EXPECTED_COUNT:
        print(f"[CẢNH BÁO] Kịch bản có {counts}, plan mong đợi {EXPECTED_COUNT}. Kiểm tra lại file kịch bản.")
    return counts


# ---------------------------------------------------------------- thiết bị

class Device:
    """Nói chuyện với recorder.ino qua Serial."""

    def __init__(self, port, baud):
        import serial  # pyserial

        self.ser = serial.Serial(port, baud, timeout=0.2)
        time.sleep(0.5)
        self.ser.reset_input_buffer()

    def ping(self):
        self.ser.reset_input_buffer()
        self.ser.write(b"p")
        deadline = time.time() + 3
        while time.time() < deadline:
            line = self.ser.readline().decode("utf-8", "replace").strip()
            if line.startswith("READY"):
                return line
        raise RuntimeError("Board không trả lời 'p'. Đã nạp recorder.ino chưa? Đúng cổng chưa?")

    def _read_exact(self, n, deadline):
        buf = bytearray()
        while len(buf) < n:
            if time.time() > deadline:
                raise TimeoutError(f"Hết giờ khi đọc dữ liệu (nhận {len(buf)}/{n} byte)")
            buf += self.ser.read(n - len(buf))
        return bytes(buf)

    def _read_frame(self, magic, count_fmt, timeout):
        deadline = time.time() + timeout
        window = b""
        while window != magic:                         # bỏ qua mọi byte lạ cho tới khi gặp đầu khung
            window = (window + self._read_exact(1, deadline))[-4:]
        (count,) = struct.unpack(count_fmt, self._read_exact(struct.calcsize(count_fmt), deadline))
        data = self._read_exact(count * 2, deadline)
        (checksum,) = struct.unpack("<I", self._read_exact(4, deadline))
        if int(np.frombuffer(data, np.uint8).sum(dtype=np.uint64)) & 0xFFFFFFFF != checksum:
            raise IOError("Sai tổng kiểm tra: dữ liệu truyền bị hỏng, thu lại mẫu này")
        return np.frombuffer(data, dtype="<i2").copy()

    def record(self):
        self.ser.reset_input_buffer()
        self.ser.write(b"r")
        return self._read_frame(b"SND1", "<I", timeout=CLIP_SAMPLES / SAMPLE_RATE + 5)

    def stream_start(self):
        self.ser.reset_input_buffer()
        self.ser.write(b"c")

    def read_block(self):
        return self._read_frame(b"BLK1", "<H", timeout=3)

    def stream_stop(self):
        self.ser.write(b"s")
        time.sleep(0.3)
        self.ser.reset_input_buffer()


class FakeDevice:
    """Âm thanh giả để thử công cụ khi chưa có board: nhiễu nền + một "câu nói" 0,6 s ở vị trí ngẫu nhiên."""

    def __init__(self):
        self.rng = np.random.default_rng()

    def ping(self):
        return f"READY fake sr={SAMPLE_RATE} shift={MIC_SHIFT} clip_ms=2000"

    def record(self):
        time.sleep(CLIP_SAMPLES / SAMPLE_RATE)
        x = self.rng.normal(0, 40, CLIP_SAMPLES)
        start = int(self.rng.uniform(0.3, 1.0) * SAMPLE_RATE)
        t = np.arange(int(0.6 * SAMPLE_RATE)) / SAMPLE_RATE
        word = 3000 * np.sin(2 * np.pi * 220 * t) * np.sin(np.pi * t / 0.6)
        x[start:start + len(t)] += word
        return np.clip(x, -32768, 32767).astype(np.int16)

    def stream_start(self):
        pass

    def read_block(self):
        time.sleep(512 / SAMPLE_RATE)
        return np.clip(self.rng.normal(0, 40, 512), -32768, 32767).astype(np.int16)

    def stream_stop(self):
        pass


def find_port():
    """Tìm cổng của ESP32: ưu tiên USB gốc của Espressif (VID 0x303A), rồi chip USB-UART CH34x / CP210x."""
    from serial.tools import list_ports

    ports = list(list_ports.comports())
    for vids in ((0x303A,), (0x1A86, 0x10C4)):
        found = [p.device for p in ports if p.vid in vids]
        if len(found) == 1:
            return found[0]
        if len(found) > 1:
            sys.exit(f"Có nhiều cổng ESP32: {found}. Chọn bằng --port")
    names = ", ".join(p.device for p in ports) or "không có"
    sys.exit(f"Không tìm thấy ESP32. Các cổng đang có: {names}. Chọn bằng --port")


# ---------------------------------------------------------------- âm thanh

def save_wav(path, x):
    path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SAMPLE_RATE)
        w.writeframes(x.astype("<i2").tobytes())


def play(x):
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as f:
        tmp = Path(f.name)
    save_wav(tmp, x)
    try:
        if sys.platform == "darwin":
            subprocess.run(["afplay", str(tmp)], check=False)
        elif sys.platform.startswith("win"):
            import winsound

            winsound.PlaySound(str(tmp), winsound.SND_FILENAME)
        else:
            subprocess.run(["aplay", "-q", str(tmp)], check=False)
    finally:
        tmp.unlink(missing_ok=True)


def analyze(x, label):
    """Đo nhanh chất lượng mẫu. Trả (dòng thông tin, danh sách cảnh báo). Chỉ cảnh báo, không tự xoá."""
    frames = x[: len(x) // 160 * 160].astype(np.float64).reshape(-1, 160)   # khung 10 ms
    energy = (frames ** 2).mean(axis=1)
    floor = np.sqrt(np.percentile(energy, 10)) + 1e-9
    peak = int(np.abs(x).max())
    active = np.where(energy > (3 * floor) ** 2)[0]                          # khung to hơn nền ~ +10 dB
    info = f"đỉnh {peak}, nền {floor:.0f}"
    warns = []
    if peak >= 32000:
        warns.append("bị rè (clipping): nói nhỏ lại hoặc lùi ra xa mic")
    if label in ("bat_den", "tat_den", "doi_mau", "unknown"):
        if len(active) == 0:
            warns.append("không nghe thấy tiếng nói (quá nhỏ hoặc nói sau khi đã hết giờ thu)")
        else:
            t0, t1 = active[0] / 100, (active[-1] + 1) / 100
            loud = np.sqrt(energy[active].mean())
            info += f", tiếng nói {t0:.2f}–{t1:.2f} s, to hơn nền {20 * np.log10(loud / floor):.0f} dB"
            if t0 < 0.05 or t1 > len(x) / SAMPLE_RATE - 0.05:
                warns.append("có thể bị cắt đầu/cuối câu: nói ngay sau chữ NÓI! và nói gọn")
            if label in COMMAND_LABELS and t1 - t0 > 1.2:
                warns.append(f"câu dài {t1 - t0:.1f} s (lệnh nên dưới 1 s): nói gọn hơn, hoặc có tiếng động lẫn vào")
    return info, warns


# ---------------------------------------------------------------- chế độ thu theo kịch bản

def ask(prompt, choices):
    while True:
        ans = input(prompt).strip().lower()
        if ans in choices:
            return ans
        print(f"  Gõ một trong: {', '.join(repr(c) if c else 'Enter' for c in choices)}")


def countdown():
    for s in ("3", "2", "1"):
        print(f"  {s}..", end="", flush=True)
        time.sleep(0.5)
    print("  NÓI!", flush=True)


def run_script(dev, args):
    items = load_script(args.script)
    check_script(items)
    todo = [it for stt, it in sorted(items.items())
            if (args.label is None or it["label"] == args.label) and args.start <= stt <= args.end]
    if not todo:
        sys.exit("Không có mẫu nào khớp --label/--start/--end")

    def path_of(it):
        return args.out / it["label"] / f'{it["label"]}.{args.speaker}.{it["stt"]:03d}.wav'

    done = sum(1 for it in todo if path_of(it).exists())
    print(f"Người nói: {args.speaker} | {len(todo)} mẫu, đã có {done} | lưu vào {args.out}")
    if done and not args.overwrite:
        print("Mẫu đã có sẽ được bỏ qua (thêm --overwrite để thu lại).")

    for k, it in enumerate(todo, 1):
        path = path_of(it)
        if path.exists() and not args.overwrite:
            continue
        print(f"\n[{k}/{len(todo)}] STT {it['stt']:03d}  nhãn {it['label']}" + (f"  ({it['group']})" if it["group"] else ""))
        print(f"  {it['desc']}")
        first = ask("  Enter = thu, s = bỏ qua, q = thoát > ", ("", "s", "q"))
        if first == "q":
            break
        if first == "s":
            continue
        while True:
            countdown()
            try:
                x = dev.record()
            except (TimeoutError, IOError) as e:
                print(f"  [LỖI] {e}")
                if ask("  r = thu lại, s = bỏ qua > ", ("r", "s")) == "s":
                    break
                continue
            info, warns = analyze(x, it["label"])
            print(f"  {info}")
            for w in warns:
                print(f"  [!] {w}")
            choice = ask("  Enter = lưu, l = nghe lại, r = thu lại, s = bỏ (không lưu), q = thoát > ",
                         ("", "l", "r", "s", "q"))
            while choice == "l":
                play(x)
                choice = ask("  Enter = lưu, l = nghe lại, r = thu lại, s = bỏ, q = thoát > ", ("", "l", "r", "s", "q"))
            if choice == "":
                save_wav(path, x)
                print(f"  Đã lưu {path}")
                break
            if choice == "r":
                continue
            if choice == "q":
                return
            break   # "s": bỏ mẫu này

    left = sum(1 for it in todo if not path_of(it).exists())
    print(f"\nXong phiên thu. Còn thiếu {left}/{len(todo)} mẫu trong phạm vi đã chọn.")


# ---------------------------------------------------------------- chế độ ghi liên tục

def run_continuous(dev, args):
    path = args.out / "continuous" / f"{args.name}.wav"
    if path.exists() and not args.overwrite:
        sys.exit(f"{path} đã có. Đổi --name hoặc thêm --overwrite")
    path.parent.mkdir(parents=True, exist_ok=True)
    total = int(args.minutes * 60 * SAMPLE_RATE)
    got = 0
    print(f"Ghi liên tục {args.minutes} phút vào {path}. Ctrl+C để dừng sớm (file vẫn được lưu).")
    print("Nhớ: KHÔNG nói 'bật đèn', 'tắt đèn', 'đổi màu'. Lỡ nói thì ghi lại phút thứ mấy để cắt bỏ.")
    w = wave.open(str(path), "wb")
    w.setnchannels(1)
    w.setsampwidth(2)
    w.setframerate(SAMPLE_RATE)
    dev.stream_start()
    last_print, level = 0.0, []
    try:
        while got < total:
            block = dev.read_block()
            w.writeframes(block.astype("<i2").tobytes())
            got += len(block)
            level.append(float(np.sqrt((block.astype(np.float64) ** 2).mean())))
            if time.time() - last_print >= 1:
                rms = max(level)
                bar = "#" * min(40, int(np.log10(rms + 1) * 10))
                print(f"\r  {got // SAMPLE_RATE // 60:02d}:{got // SAMPLE_RATE % 60:02d}  mức {rms:6.0f} {bar:<40}",
                      end="", flush=True)
                last_print, level = time.time(), []
    except KeyboardInterrupt:
        print("\n  Dừng sớm.")
    finally:
        dev.stream_stop()
        w.close()
    print(f"\nĐã lưu {got / SAMPLE_RATE:.0f} s vào {path}")


# ---------------------------------------------------------------- main

def main():
    p = argparse.ArgumentParser(description="NC-01: thu âm dữ liệu train bằng INMP441 + ESP32-S3")
    p.add_argument("--speaker", help="tên người nói, chữ thường không dấu: tung | viet | von | tts")
    p.add_argument("--label", choices=LABELS, help="chỉ thu một nhãn")
    p.add_argument("--start", type=int, default=1, help="STT bắt đầu (mặc định 1)")
    p.add_argument("--end", type=int, default=999, help="STT kết thúc")
    p.add_argument("--continuous", action="store_true", help="ghi liên tục (phần II của kịch bản)")
    p.add_argument("--name", help="tên file ghi liên tục, ví dụ talk_01")
    p.add_argument("--minutes", type=float, default=5, help="số phút ghi liên tục (mặc định 5)")
    p.add_argument("--port", help="cổng Serial; bỏ trống để tự tìm; 'fake' để chạy thử không cần board")
    p.add_argument("--baud", type=int, default=921600, help="chỉ dùng cho cổng UART/COM (mặc định 921600)")
    p.add_argument("--script", type=Path, default=DEFAULT_SCRIPT, help="file kịch bản markdown")
    p.add_argument("--out", type=Path, default=None, help="thư mục lưu (mặc định voice_data/ ở gốc repo)")
    p.add_argument("--overwrite", action="store_true", help="thu lại cả mẫu đã có")
    args = p.parse_args()

    if args.continuous:
        if not args.name or not re.fullmatch(r"[a-z0-9_]+", args.name):
            p.error("--continuous cần --name gồm chữ thường, số, gạch dưới (ví dụ talk_01)")
    elif not args.speaker or not re.fullmatch(r"[a-z0-9]+", args.speaker):
        p.error("cần --speaker gồm chữ thường và số, không dấu, không dấu chấm (ví dụ tung)")

    fake = args.port == "fake"
    if args.out is None:
        # Chạy thử thì không ghi vào voice_data thật, tránh lẫn âm thanh giả vào dữ liệu train
        args.out = Path(tempfile.gettempdir()) / "nc01_voice_data_fake" if fake else DEFAULT_OUT
    dev = FakeDevice() if fake else Device(args.port or find_port(), args.baud)

    ready = dev.ping()
    print(f"Board: {ready}")
    m = re.search(r"shift=(\d+)", ready)
    if m and int(m.group(1)) != MIC_SHIFT:
        sys.exit(f"recorder.ino dùng shift={m.group(1)} nhưng record.py/firmware dùng {MIC_SHIFT}: phải giống nhau")

    try:
        run_continuous(dev, args) if args.continuous else run_script(dev, args)
    except KeyboardInterrupt:
        print("\nĐã thoát. Các mẫu đã lưu vẫn còn; chạy lại lệnh cũ sẽ tiếp tục từ mẫu còn thiếu.")


if __name__ == "__main__":
    main()

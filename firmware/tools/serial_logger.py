#!/usr/bin/env python3
"""Ghi log Serial từ ESP32-S3 ra file .log (có timestamp) và trích xuất bảng .csv cho NC-01.

Cách dùng:
    firmware/tools/nc01_train/.venv/bin/python firmware/tools/serial_logger.py
    firmware/tools/nc01_train/.venv/bin/python firmware/tools/serial_logger.py --port /dev/cu.usbmodem1101
    firmware/tools/nc01_train/.venv/bin/python firmware/tools/serial_logger.py --only-nc01

Lưu ý: Đóng Serial Monitor của Arduino IDE trước khi chạy vì 1 cổng Serial chỉ mở được bởi 1 chương trình.
"""
from __future__ import annotations

import argparse
import csv
import datetime as dt
import re
import sys
import time
from pathlib import Path

import serial
from serial.tools import list_ports

RE_IDLE = re.compile(
    r"\[NC-01\]\s+idle\s+rms=(?P<rms>[\d.]+)\s+noise=(?P<noise>[\d.]+)\s+thr=(?P<thr>[\d.]+)\s+\(tran\s+(?P<tran>\d+)\)"
)
RE_VAD = re.compile(
    r"\[NC-01\]\s+vad\s+rms=(?P<rms>[\d.]+)\s+noise=(?P<noise>[\d.]+)\s+->\s+"
    r"(?P<label>\S+)\s+(?P<prob>[\d.]+)"
    r"(?:\s+\[b=(?P<b>[\d.]+)\s+t=(?P<t>[\d.]+)\s+d=(?P<d>[\d.]+)\s+u=(?P<u>[\d.]+)\s+n=(?P<n>[\d.]+)\])?"
    r"\s+\((?:feat\s+)?(?P<feat>\d+)\s*ms(?:\+|,\s*invoke\s+)(?P<invoke>\d+)\s*ms,\s*tran\s+(?P<tran>\d+)\)"
)

CSV_FIELDS = [
    "timestamp", "mode", "rms", "noise", "thr",
    "label", "prob", "b", "t", "d", "u", "n",
    "feat_ms", "invoke_ms", "tran",
]


def detect_esp32_port() -> str | None:
    ports = list(list_ports.comports())
    if not ports:
        return None
    keywords = ("usbmodem", "usbserial", "slab", "cp210", "ch340", "wch", "esp32", "ttyusb", "ttyacm")
    candidates = [
        p for p in ports
        if any(k in (p.device + " " + (p.description or "")).lower() for k in keywords)
    ]
    if len(candidates) == 1:
        return candidates[0].device
    if candidates:
        print("Tìm thấy nhiều cổng USB Serial:")
        for i, p in enumerate(candidates, 1):
            print(f"  [{i}] {p.device}  ({p.description})")
        print(f"Mặc định chọn: {candidates[0].device} (dùng --port để chỉ định cổng khác)")
        return candidates[0].device
    print("Các cổng Serial hiện có:")
    for p in ports:
        print(f"  - {p.device}  ({p.description})")
    return None


def parse_nc01_row(ts: str, line: str) -> dict[str, str] | None:
    m = RE_VAD.search(line)
    if m:
        return {
            "timestamp": ts,
            "mode": "vad",
            "rms": m.group("rms"),
            "noise": m.group("noise"),
            "thr": "",
            "label": m.group("label"),
            "prob": m.group("prob"),
            "b": m.group("b") or "",
            "t": m.group("t") or "",
            "d": m.group("d") or "",
            "u": m.group("u") or "",
            "n": m.group("n") or "",
            "feat_ms": m.group("feat"),
            "invoke_ms": m.group("invoke"),
            "tran": m.group("tran"),
        }
    m = RE_IDLE.search(line)
    if m:
        return {
            "timestamp": ts,
            "mode": "idle",
            "rms": m.group("rms"),
            "noise": m.group("noise"),
            "thr": m.group("thr"),
            "label": "",
            "prob": "",
            "b": "",
            "t": "",
            "d": "",
            "u": "",
            "n": "",
            "feat_ms": "",
            "invoke_ms": "",
            "tran": m.group("tran"),
        }
    return None


def main() -> int:
    parser = argparse.ArgumentParser(description="Ghi log Serial từ ESP32-S3 ra file .log và .csv")
    parser.add_argument("--port", help="Cổng Serial (vd: /dev/cu.usbmodem1101). Bỏ trống để tự tìm.")
    parser.add_argument("--baud", type=int, default=115200, help="Tốc độ baud (mặc định: 115200)")
    parser.add_argument("--out", help="Đường dẫn file .log đầu ra (mặc định: firmware/tools/logs/serial_<time>.log)")
    parser.add_argument("--only-nc01", action="store_true", help="Chỉ hiển thị & lưu các dòng [NC-01]")
    parser.add_argument("--no-csv", action="store_true", help="Không tạo thêm file .csv cho NC-01")
    args = parser.parse_args()

    port = args.port or detect_esp32_port()
    if not port:
        print("Không tìm thấy cổng Serial ESP32. Hãy cắm cáp USB hoặc truyền --port.", file=sys.stderr)
        return 1

    if args.out:
        log_path = Path(args.out)
    else:
        logs_dir = Path(__file__).resolve().parent / "logs"
        logs_dir.mkdir(parents=True, exist_ok=True)
        stamp = dt.datetime.now().strftime("%Y%m%d_%H%M%S")
        log_path = logs_dir / f"serial_{stamp}.log"
    log_path.parent.mkdir(parents=True, exist_ok=True)

    csv_path = log_path.with_name(f"{log_path.stem}_nc01.csv")

    print(f"Cổng Serial : {port} @ {args.baud} baud")
    print(f"File log    : {log_path}")
    if not args.no_csv:
        print(f"File CSV    : {csv_path}")
    print("Nhấn Ctrl+C để dừng ghi log.\n" + "-" * 60)

    csv_file = None
    csv_writer = None
    try:
        with log_path.open("a", encoding="utf-8", buffering=1) as log_f:
            if not args.no_csv:
                is_new = not csv_path.exists() or csv_path.stat().st_size == 0
                csv_file = csv_path.open("a", encoding="utf-8", newline="")
                csv_writer = csv.DictWriter(csv_file, fieldnames=CSV_FIELDS)
                if is_new:
                    csv_writer.writeheader()
                    csv_file.flush()

            while True:
                try:
                    with serial.Serial(port, args.baud, timeout=0.5) as ser:
                        while True:
                            raw = ser.readline()
                            if not raw:
                                continue
                            line = raw.decode("utf-8", errors="replace").rstrip("\r\n")
                            if not line:
                                continue
                            if args.only_nc01 and "[NC-01]" not in line:
                                continue

                            ts = dt.datetime.now().strftime("%Y-%m-%d %H:%M:%S.%f")[:-3]
                            formatted = f"[{ts}] {line}"
                            print(formatted, flush=True)
                            log_f.write(formatted + "\n")

                            if csv_writer is not None and "[NC-01]" in line:
                                row = parse_nc01_row(ts, line)
                                if row is not None:
                                    csv_writer.writerow(row)
                                    csv_file.flush()
                except serial.SerialException as exc:
                    msg = f"[{dt.datetime.now().strftime('%H:%M:%S')}] Mất kết nối ({exc}). Thử nối lại sau 2s..."
                    print(msg, file=sys.stderr, flush=True)
                    time.sleep(2.0)
    except KeyboardInterrupt:
        print(f"\nĐã dừng ghi log. File đã lưu tại: {log_path}")
    finally:
        if csv_file is not None:
            csv_file.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

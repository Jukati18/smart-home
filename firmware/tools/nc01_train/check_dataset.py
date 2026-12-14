#!/usr/bin/env python3
"""Kiểm tra chất lượng dữ liệu thu âm NC-01: phát hiện clipping, lệch RMS và shortcut bias nền phòng.

Cách dùng:
    firmware/tools/nc01_train/.venv/bin/python firmware/tools/nc01_train/check_dataset.py
    firmware/tools/nc01_train/.venv/bin/python firmware/tools/nc01_train/check_dataset.py --all
"""
from __future__ import annotations

import argparse
from collections import Counter
from pathlib import Path
import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import StratifiedKFold, cross_val_score

from dataset import LABELS, extract_best_1s_window, load_raw_dataset, resolve_voice_data_dir
from features import SAMPLE_RATE

CLIP_THRESHOLD = 0.99
CLIP_MIN_SAMPLES = 10
QUIET_SPEECH_RMS_INT16 = 800.0
LOUD_SPEECH_RMS_INT16 = 12000.0
BAND_EDGES = [(20, 300), (300, 1000), (1000, 3000), (3000, 8000)]


def band_ratios(x: np.ndarray, sr: int = SAMPLE_RATE) -> list[float]:
    spec = np.abs(np.fft.rfft(x * np.hanning(len(x)))) ** 2
    freqs = np.fft.rfftfreq(len(x), 1.0 / sr)
    total = float(np.sum(spec) + 1e-12)
    return [float(np.sum(spec[(freqs >= lo) & (freqs < hi)]) / total) for lo, hi in BAND_EDGES]


def quietest_segment(x: np.ndarray, seg_len: int = 3200) -> np.ndarray:
    if len(x) <= seg_len:
        return x
    best_e = float("inf")
    best_s = 0
    for s in range(0, len(x) - seg_len + 1, 800):
        e = float(np.mean(x[s : s + seg_len] ** 2))
        if e < best_e:
            best_e = e
            best_s = s
    return x[best_s : best_s + seg_len]


def main() -> int:
    parser = argparse.ArgumentParser(description="Kiểm tra chất lượng dữ liệu thu âm NC-01")
    parser.add_argument("--data-dir", type=Path, help="Thư mục voice_data (mặc định tự tìm)")
    parser.add_argument("--all", action="store_true", help="In toàn bộ danh sách file bị cảnh báo")
    args = parser.parse_args()

    data_dir = args.data_dir or resolve_voice_data_dir()
    audios, y_all, paths = load_raw_dataset(data_dir)
    if len(audios) == 0:
        print(f"Không tìm thấy file .wav nào trong {data_dir}")
        return 1

    print(f"Thư mục dữ liệu : {data_dir}")
    print(f"Tổng số file WAV: {len(audios)}")
    print("=" * 88)

    flagged: list[tuple[str, str, float, float, int, list[str]]] = []
    quiet_feats: list[np.ndarray] = []
    quiet_labels: list[int] = []
    class_rms_means: dict[str, float] = {}

    for lbl_id, lbl in enumerate(LABELS):
        idxs = [i for i, y in enumerate(y_all) if y == lbl_id]
        if not idxs:
            print(f"\n[{lbl}] CHƯA CÓ FILE NÀO!")
            continue

        speakers = Counter(
            paths[i].stem.split(".")[1] if len(paths[i].stem.split(".")) >= 2 else "unknown"
            for i in idxs
        )
        rms_list: list[float] = []
        qrms_list: list[float] = []
        bands_list: list[list[float]] = []
        clipped_count = 0

        for i in idxs:
            x = audios[i]
            w = extract_best_1s_window(x)
            rms_i16 = float(np.sqrt(np.mean(w * w)) * 32768.0)
            peak = float(np.max(np.abs(w)))
            n_clip = int(np.sum(np.abs(w) >= CLIP_THRESHOLD))
            qseg = quietest_segment(x, 3200)
            qrms_i16 = float(np.sqrt(np.mean(qseg * qseg)) * 32768.0)

            rms_list.append(rms_i16)
            qrms_list.append(qrms_i16)
            bands_list.append(band_ratios(w))

            reasons: list[str] = []
            if n_clip >= CLIP_MIN_SAMPLES:
                clipped_count += 1
                reasons.append(f"CLIP({n_clip} mẫu)")
            if lbl != "noise":
                if rms_i16 < QUIET_SPEECH_RMS_INT16:
                    reasons.append("QUÁ NHỎ")
                elif rms_i16 > LOUD_SPEECH_RMS_INT16:
                    reasons.append("QUÁ TO")
            if reasons:
                flagged.append((lbl, paths[i].name, rms_i16, peak, n_clip, reasons))

            if lbl_id <= 2:
                qb = band_ratios(qseg)
                q_spec = np.log(np.abs(np.fft.rfft(qseg * np.hanning(len(qseg)), n=512)) ** 2 + 1e-8)
                quiet_feats.append(
                    np.concatenate([[qrms_i16 / 32768.0], qb, [float(np.mean(q_spec)), float(np.std(q_spec))]])
                )
                quiet_labels.append(lbl_id)

        mean_rms = float(np.mean(rms_list))
        class_rms_means[lbl] = mean_rms
        bands_mean = np.mean(bands_list, axis=0) * 100.0
        clip_pct = clipped_count * 100.0 / len(idxs)
        print(f"\n[{lbl}] n={len(idxs)} | speakers={dict(speakers)}")
        print(
            f"  RMS 1s    : mean={mean_rms:.0f} (min={np.min(rms_list):.0f}, max={np.max(rms_list):.0f}) "
            f"| Nền 200ms: mean={np.mean(qrms_list):.0f}"
        )
        print(
            f"  Clipping  : {clipped_count}/{len(idxs)} file ({clip_pct:.1f}%) "
            f"| Dải tần [20-300, 300-1k, 1k-3k, 3k-8k]: "
            f"{bands_mean[0]:.1f}%, {bands_mean[1]:.1f}%, {bands_mean[2]:.1f}%, {bands_mean[3]:.1f}%"
        )

    print("\n" + "=" * 88)
    # 1. Kiểm tra lệch RMS giữa 3 lệnh
    cmd_rms = [class_rms_means[k] for k in ("bat_den", "tat_den", "doi_mau") if k in class_rms_means]
    if len(cmd_rms) >= 2 and min(cmd_rms) > 0:
        ratio = max(cmd_rms) / min(cmd_rms)
        status = "CẢNH BÁO LỆCH LỚN" if ratio >= 2.0 else "ỔN"
        print(f"[1] Tỷ lệ lệch RMS giữa 3 lệnh (max/min): {ratio:.2f}x -> {status}")

    # 2. Kiểm tra Shortcut Bias nền im lặng
    if len(set(quiet_labels)) == 3 and min(Counter(quiet_labels).values()) >= 5:
        X_q = np.array(quiet_feats)
        y_q = np.array(quiet_labels)
        X_q_norm = (X_q - X_q.mean(axis=0)) / (X_q.std(axis=0) + 1e-8)
        cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=42)
        acc = float(cross_val_score(LogisticRegression(max_iter=1000), X_q_norm, y_q, cv=cv).mean()) * 100.0
        status = "CẢNH BÁO SHORTCUT BIAS (nên thu xen kẽ các lệnh)" if acc >= 45.0 else "ỔN"
        print(f"[2] Shortcut Test (phân loại 3 lệnh chỉ từ 200ms im lặng): {acc:.1f}% (ngẫu nhiên=33.3%) -> {status}")

    # 3. Danh sách file cần thu lại
    print(f"[3] Số file bị cảnh báo chất lượng: {len(flagged)}/{len(audios)}")
    if flagged:
        limit = len(flagged) if args.all else min(20, len(flagged))
        for lbl, fname, rms_i16, peak, n_clip, reasons in flagged[:limit]:
            print(f"    - [{lbl:7s}] {fname:<28s} rms={rms_i16:6.0f} peak={peak:.3f} -> {', '.join(reasons)}")
        if not args.all and len(flagged) > limit:
            print(f"    ... còn {len(flagged) - limit} file nữa (chạy thêm --all để xem hết)")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())

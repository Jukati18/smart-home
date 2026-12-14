"""Dataset loading, stratified split, and audio/SpecAugment for NC-01."""
from __future__ import annotations

from collections import Counter
from pathlib import Path
import numpy as np
import soundfile as sf
import librosa
from sklearn.model_selection import StratifiedShuffleSplit

from features import SAMPLE_RATE, WINDOW_SAMPLES, extract_log_mel

LABELS = ["bat_den", "tat_den", "doi_mau", "unknown", "noise"]
LABEL_TO_ID = {name: idx for idx, name in enumerate(LABELS)}
TARGET_SPEECH_RMS = 0.12  # ~3930 trên thang int16, đưa các lớp giọng nói về cùng mặt bằng trước khi augment


def normalize_speech_rms(
    audio: np.ndarray,
    target_rms: float = TARGET_SPEECH_RMS,
    max_peak: float = 0.95,
) -> np.ndarray:
    """Scale speech window to a consistent target RMS without introducing new clipping."""
    rms = float(np.sqrt(np.mean(audio * audio)))
    if rms < 1e-5:
        return audio.astype(np.float32)
    gain = target_rms / rms
    peak = float(np.max(np.abs(audio)) + 1e-8)
    if peak * gain > max_peak:
        gain = max_peak / peak
    return np.clip(audio * gain, -1.0, 1.0).astype(np.float32)


def resolve_voice_data_dir() -> Path:
    repo_root = Path(__file__).resolve().parents[3]
    for candidate in [repo_root / "firmware" / "voice_data", repo_root / "data" / "voice_data"]:
        if candidate.exists() and any(candidate.rglob("*.wav")):
            return candidate
    raise FileNotFoundError("Khong tim thay thu muc voice_data chua file .wav")


def load_wav_16k(path: Path) -> np.ndarray:
    """Load WAV as float32 in [-1.0, 1.0] at 16 kHz mono."""
    audio, sr = sf.read(str(path), dtype="float32")
    if audio.ndim > 1:
        audio = np.mean(audio, axis=1)
    if sr != SAMPLE_RATE:
        audio = librosa.resample(audio, orig_sr=sr, target_sr=SAMPLE_RATE)
    return audio.astype(np.float32)


def extract_best_1s_window(audio: np.ndarray) -> np.ndarray:
    """Pick the 1-second window centered around peak RMS energy."""
    if len(audio) <= WINDOW_SAMPLES:
        return np.pad(audio, (0, WINDOW_SAMPLES - len(audio)))
    step = 800
    best_start = (len(audio) - WINDOW_SAMPLES) // 2
    best_energy = -1.0
    for start in range(0, len(audio) - WINDOW_SAMPLES + 1, step):
        seg = audio[start : start + WINDOW_SAMPLES]
        e = float(np.mean(seg * seg))
        if e > best_energy:
            best_energy = e
            best_start = start
    return audio[best_start : best_start + WINDOW_SAMPLES]


def random_crop_1s(audio: np.ndarray, rng: np.random.Generator, max_shift_ms: int = 250) -> np.ndarray:
    """Crop a 1-second window with random shift around peak energy."""
    if len(audio) <= WINDOW_SAMPLES:
        out = np.pad(audio, (0, WINDOW_SAMPLES - len(audio)))
        shift = int(rng.integers(-WINDOW_SAMPLES // 8, WINDOW_SAMPLES // 8 + 1))
        return np.roll(out, shift)
    step = 800
    best_start = (len(audio) - WINDOW_SAMPLES) // 2
    best_energy = -1.0
    for start in range(0, len(audio) - WINDOW_SAMPLES + 1, step):
        seg = audio[start : start + WINDOW_SAMPLES]
        e = float(np.mean(seg * seg))
        if e > best_energy:
            best_energy = e
            best_start = start
    max_shift = int(SAMPLE_RATE * max_shift_ms / 1000)
    lo = max(0, best_start - max_shift)
    hi = min(len(audio) - WINDOW_SAMPLES, best_start + max_shift)
    start = int(rng.integers(lo, hi + 1)) if hi > lo else best_start
    return audio[start : start + WINDOW_SAMPLES]


def augment_waveform(
    audio: np.ndarray,
    label_name: str,
    noise_pool: list[np.ndarray],
    rng: np.random.Generator,
) -> np.ndarray:
    """Apply time shift, speed, pitch, volume, and background noise augmentation."""
    x = audio.copy()

    if label_name == "noise":
        # Under CMVN (norm=B), pure volume scaling cancels out, so diversify noise spectrum.
        x = random_crop_1s(x, rng, max_shift_ms=400)
        if rng.random() < 0.5:
            x = x[::-1].copy()
        if noise_pool and rng.random() < 0.7:
            n2 = random_crop_1s(noise_pool[int(rng.integers(0, len(noise_pool)))], rng, max_shift_ms=400)
            mix = float(rng.uniform(0.2, 0.8))
            x = (1.0 - mix) * x + mix * n2
        if rng.random() < 0.4:
            n_steps = float(rng.uniform(-3.0, 3.0))
            if abs(n_steps) > 0.3:
                x = librosa.effects.pitch_shift(x, sr=SAMPLE_RATE, n_steps=n_steps)
        if rng.random() < 0.4:
            rms = float(np.sqrt(np.mean(x * x)) + 1e-6)
            white = rng.normal(0.0, rms * float(rng.uniform(0.1, 0.5)), size=len(x)).astype(np.float32)
            x = x + white
        gain_db = float(rng.uniform(-12.0, 3.0))
        x = x * (10.0 ** (gain_db / 20.0))
        return np.clip(x, -1.0, 1.0).astype(np.float32)

    # Moderate pitch & speed perturbation on speech classes (2 real speakers available)
    if rng.random() < 0.70:
        rate = float(rng.uniform(0.90, 1.10))
        if abs(rate - 1.0) > 0.02:
            x = librosa.effects.time_stretch(x, rate=rate)
    if rng.random() < 0.70:
        n_steps = float(rng.uniform(-2.5, 2.5))
        if abs(n_steps) > 0.25:
            x = librosa.effects.pitch_shift(x, sr=SAMPLE_RATE, n_steps=n_steps)

    x = random_crop_1s(x, rng, max_shift_ms=320)
    # Chuẩn hoá RMS về cùng mặt bằng trước khi nhân gain ngẫu nhiên để tránh bias âm lượng giữa các lớp
    x = normalize_speech_rms(x)

    # Volume gain: -18 dB to +4 dB, avoiding extra artificial clipping
    gain_db = float(rng.uniform(-18.0, 4.0))
    gain = 10.0 ** (gain_db / 20.0)
    peak = float(np.max(np.abs(x)) + 1e-8)
    if peak * gain > 0.98:
        gain = min(gain, 0.98 / peak)
    x = x * gain

    # Mix background noise (SNR 2..22 dB)
    if noise_pool and rng.random() < 0.65:
        n_wav = noise_pool[int(rng.integers(0, len(noise_pool)))]
        n_seg = random_crop_1s(n_wav, rng, max_shift_ms=400)
        sig_rms = float(np.sqrt(np.mean(x * x)) + 1e-8)
        noi_rms = float(np.sqrt(np.mean(n_seg * n_seg)) + 1e-8)
        snr_db = float(rng.uniform(2.0, 22.0))
        target_noi_rms = sig_rms / (10.0 ** (snr_db / 20.0))
        x = x + n_seg * (target_noi_rms / noi_rms)

    return np.clip(x, -1.0, 1.0).astype(np.float32)


def spec_augment(log_mel: np.ndarray, rng: np.random.Generator) -> np.ndarray:
    """Apply SpecAugment (1 freq mask <= 5, 1 time mask <= 5)."""
    out = log_mel.copy()
    fill = float(np.mean(out))
    if rng.random() < 0.5:
        f = int(rng.integers(1, 6))
        f0 = int(rng.integers(0, out.shape[1] - f + 1))
        out[:, f0 : f0 + f] = fill
    if rng.random() < 0.5:
        t = int(rng.integers(1, 6))
        t0 = int(rng.integers(0, out.shape[0] - t + 1))
        out[t0 : t0 + t, :] = fill
    return out


def load_raw_dataset(data_dir: Path | None = None) -> tuple[list[np.ndarray], np.ndarray, list[Path]]:
    data_dir = data_dir or resolve_voice_data_dir()
    audios: list[np.ndarray] = []
    labels: list[int] = []
    paths: list[Path] = []
    for label_name in LABELS:
        folder = data_dir / label_name
        if not folder.exists():
            continue
        for wav_path in sorted(folder.glob("*.wav")):
            audios.append(load_wav_16k(wav_path))
            labels.append(LABEL_TO_ID[label_name])
            paths.append(wav_path)
    return audios, np.array(labels, dtype=np.int32), paths


def build_splits(
    normalize_window: bool = False,
    aug_per_sample: int = 18,
    seed: int = 42,
) -> dict[str, tuple[np.ndarray, np.ndarray]]:
    """Return train/val/test feature tensors (N, 49, 40, 1) and labels."""
    audios, y_all, paths = load_raw_dataset()

    # Cảnh báo nhanh nếu tập dữ liệu có file bị clipping nặng (>= 10 mẫu chạm biên ±0.99)
    clipped_by_label: dict[str, int] = {}
    for aud, lbl_id in zip(audios, y_all):
        w = extract_best_1s_window(aud)
        if int(np.sum(np.abs(w) >= 0.99)) >= 10:
            name = LABELS[int(lbl_id)]
            clipped_by_label[name] = clipped_by_label.get(name, 0) + 1
    if clipped_by_label:
        print(f"[WARN] Phat hien file bi clipping (vo tieng): {clipped_by_label} (chay check_dataset.py de xem chi tiet)")

    speakers = [p.stem.split(".")[1] if len(p.stem.split(".")) >= 2 else "unknown" for p in paths]
    pair_keys = np.array([f"{int(y)}_{s}" for y, s in zip(y_all, speakers)])
    strat_keys = pair_keys if min(Counter(pair_keys).values()) >= 4 else y_all

    sss1 = StratifiedShuffleSplit(n_splits=1, test_size=0.30, random_state=seed)
    train_idx, temp_idx = next(sss1.split(np.zeros(len(y_all)), strat_keys))

    sss2 = StratifiedShuffleSplit(n_splits=1, test_size=0.50, random_state=seed)
    val_rel, test_rel = next(sss2.split(np.zeros(len(temp_idx)), strat_keys[temp_idx]))
    val_idx = temp_idx[val_rel]
    test_idx = temp_idx[test_rel]

    noise_pool = [audios[i] for i in train_idx if y_all[i] == LABEL_TO_ID["noise"]]
    rng = np.random.default_rng(seed)

    # Train features (original best 1s + augmented copies)
    x_train_list: list[np.ndarray] = []
    y_train_list: list[int] = []
    for i in train_idx:
        lbl = int(y_all[i])
        lbl_name = LABELS[lbl]
        clean_1s = extract_best_1s_window(audios[i])
        if lbl_name != "noise":
            clean_1s = normalize_speech_rms(clean_1s)
        x_train_list.append(extract_log_mel(clean_1s, normalize_window=normalize_window))
        y_train_list.append(lbl)
        for _ in range(aug_per_sample):
            aug_wav = augment_waveform(audios[i], lbl_name, noise_pool, rng)
            feat = extract_log_mel(aug_wav, normalize_window=normalize_window)
            feat = spec_augment(feat, rng)
            x_train_list.append(feat)
            y_train_list.append(lbl)

    def _eval_split(indices: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        xs = []
        for i in indices:
            w = extract_best_1s_window(audios[i])
            if LABELS[int(y_all[i])] != "noise":
                w = normalize_speech_rms(w)
            xs.append(extract_log_mel(w, normalize_window=normalize_window))
        ys = y_all[indices]
        return np.array(xs, dtype=np.float32)[..., None], ys

    x_train = np.array(x_train_list, dtype=np.float32)[..., None]
    y_train = np.array(y_train_list, dtype=np.int32)
    perm = rng.permutation(len(y_train))

    return {
        "train": (x_train[perm], y_train[perm]),
        "val": _eval_split(val_idx),
        "test": _eval_split(test_idx),
    }

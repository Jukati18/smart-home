"""Evaluate saved int8 TFLite model vs float Keras model on test split."""
from __future__ import annotations

import json
from pathlib import Path
import numpy as np
import tensorflow as tf
from sklearn.metrics import accuracy_score, classification_report, confusion_matrix

from dataset import LABELS, build_splits
from train import run_tflite_int8


def main() -> None:
    tool_dir = Path(__file__).resolve().parent
    models_dir = tool_dir / "models"
    meta = json.loads((models_dir / "model_meta.json").read_text(encoding="utf-8"))
    norm = bool(meta["best"]["normalize_window"])

    splits = build_splits(normalize_window=norm, aug_per_sample=0, seed=42)
    x_test, y_test = splits["test"]

    float_model = tf.keras.models.load_model(models_dir / "nc01_float.keras")
    float_preds = np.argmax(float_model.predict(x_test, verbose=0), axis=1)
    float_acc = float(accuracy_score(y_test, float_preds))

    tflite_bytes = (models_dir / "nc01_int8.tflite").read_bytes()
    int8_preds, _ = run_tflite_int8(tflite_bytes, x_test)
    int8_acc = float(accuracy_score(y_test, int8_preds))

    print(f"Float test acc: {float_acc:.4f}")
    print(f"Int8  test acc: {int8_acc:.4f} (diff={int8_acc - float_acc:+.4f})")
    print("\nClassification report (Int8):")
    print(classification_report(y_test, int8_preds, target_names=LABELS, zero_division=0))
    print("Confusion matrix (Int8):")
    print(confusion_matrix(y_test, int8_preds, labels=list(range(len(LABELS)))))


if __name__ == "__main__":
    main()

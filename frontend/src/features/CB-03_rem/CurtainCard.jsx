// CB-03 (K' Vớn): thanh trượt độ mở rèm cuộn 0-100% (0..3500 bước) + chỉnh khít mép an toàn chỉ khi đang ở 0%
import { useEffect, useRef, useState } from "react";
import Card from "../../components/Card";
import useSocket from "../../hooks/useSocket";
import { apiGet, apiSend } from "../../lib/api";

const INITIAL_STATUS = {
  known: false,
  percent: null,
  steps: null,
  maxSteps: null,
  moving: false,
  needsCalibration: null,
  online: false,
  pending: false,
  timedOut: false,
};

export default function CurtainCard() {
  const live = useSocket("curtain");
  const [status, setStatus] = useState(INITIAL_STATUS);
  const [draft, setDraft] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [showTrim, setShowTrim] = useState(false);
  const [busyTrim, setBusyTrim] = useState(false);
  const [error, setError] = useState("");
  const keyTimerRef = useRef(null);

  useEffect(() => {
    let alive = true;
    apiGet("/api/curtain")
      .then((d) => {
        if (!alive || !d) return;
        setStatus((prev) => ({ ...prev, ...d }));
        if (typeof d.percent === "number") setDraft(d.percent);
      })
      .catch((err) => alive && setError(err.message));
    return () => {
      alive = false;
      clearTimeout(keyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!live) return;
    setStatus((prev) => ({ ...prev, ...live }));
    if (!dragging && typeof live.percent === "number") setDraft(live.percent);
  }, [live, dragging]);

  const sendPercent = async (percent) => {
    setError("");
    try {
      const res = await apiSend("/api/curtain", "POST", { percent });
      if (res?.status) setStatus((prev) => ({ ...prev, ...res.status }));
    } catch (err) {
      setError(err.message || "Không gửi được lệnh rèm.");
    }
  };

  const handlePointerUp = () => {
    setDragging(false);
    sendPercent(draft);
  };

  const handleKeyUp = (e) => {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) return;
    clearTimeout(keyTimerRef.current);
    const nextVal = Number(e.currentTarget.value);
    keyTimerRef.current = setTimeout(() => sendPercent(nextVal), 250);
  };

  const sendTrim = async (payload) => {
    setError("");
    setBusyTrim(true);
    try {
      const res = await apiSend("/api/curtain/calibrate", "POST", payload);
      if (res?.status) setStatus((prev) => ({ ...prev, ...res.status }));
    } catch (err) {
      setError(err.message || "Chỉnh khít mép rèm thất bại.");
    } finally {
      setBusyTrim(false);
    }
  };

  const atZero = status.known && status.percent === 0;
  const sliderDisabled = busyTrim || (status.known && !status.online);
  const trimDisabled = busyTrim || !status.known || !status.online || status.moving || !atZero;

  let note = "";
  if (status.known && !status.online) note = "Thiết bị mất kết nối";
  else if (status.timedOut) note = "Hết thời gian chờ thiết bị phản hồi";
  else if (status.moving) note = "Đang di chuyển...";
  else if (status.pending) note = "Đang chờ thiết bị...";
  else if (status.needsCalibration) note = "Vừa mất điện khi đang quay – kéo về 0% để kiểm tra khít mép";
  else if (!status.known) note = "Chưa nhận trạng thái từ thiết bị";

  const stepInfo =
    !dragging && typeof status.steps === "number" && typeof status.maxSteps === "number"
      ? ` (${status.steps}/${status.maxSteps} bước)`
      : "";

  return (
    <Card title="Rèm">
      <input
        type="range"
        min="0"
        max="100"
        step="1"
        value={draft}
        disabled={sliderDisabled}
        onPointerDown={() => setDragging(true)}
        onChange={(e) => setDraft(Number(e.target.value))}
        onPointerUp={handlePointerUp}
        onKeyUp={handleKeyUp}
        className="slider"
      />
      <div className="field" style={{ padding: "4px 0" }}>
        <span>
          Độ mở {status.known || dragging ? `${draft}%` : "__%"}
          {stepInfo && <span className="muted">{stepInfo}</span>}
        </span>
        <button type="button" className="linkbtn" onClick={() => setShowTrim((v) => !v)}>
          {showTrim ? "Ẩn chỉnh mép" : "Chỉnh mép 0%"}
        </button>
      </div>
      {note && <p className="muted" style={{ margin: "4px 0 0" }}>{note}</p>}
      {error && <p style={{ color: "#c0392b", margin: "4px 0 0" }}>{error}</p>}

      {showTrim && (
        <div style={{ marginTop: 10, paddingTop: 8, borderTop: "1px solid #ddd" }}>
          <p className="muted" style={{ margin: "0 0 8px", fontSize: "0.9em" }}>
            {atZero
              ? "Nhích nhẹ để mép rèm vừa đóng kín (vị trí sau khi nhích tự giữ làm mốc 0%):"
              : "Kéo thanh trượt về 0% trước để mở khóa chỉnh khít mép rèm."}
          </p>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <button type="button" className="btn" disabled={trimDisabled} onClick={() => sendTrim({ action: "jog", steps: -200 })}>Hạ -200</button>
            <button type="button" className="btn" disabled={trimDisabled} onClick={() => sendTrim({ action: "jog", steps: -50 })}>Hạ -50</button>
            <button type="button" className="btn" disabled={trimDisabled} onClick={() => sendTrim({ action: "jog", steps: 50 })}>Thu +50</button>
            <button type="button" className="btn" disabled={trimDisabled} onClick={() => sendTrim({ action: "jog", steps: 200 })}>Thu +200</button>
            {status.needsCalibration && atZero && (
              <button type="button" className="btn primary" disabled={trimDisabled} onClick={() => sendTrim({ action: "set_zero" })}>
                Đã khít 0%
              </button>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}

// CB-03 (K' Vớn): thanh trượt độ mở rèm cuộn 0-100% + cụm hiệu chuẩn gọn (bước tinh/thô + Đặt mốc 0%)
import { useEffect, useRef, useState } from "react";
import Card from "../../components/Card";
import useSocket from "../../hooks/useSocket";
import { apiGet, apiSend } from "../../lib/api";

const INITIAL_STATUS = {
  known: false,
  percent: null,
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
  const [showCalibrate, setShowCalibrate] = useState(false);
  const [busyCalibrate, setBusyCalibrate] = useState(false);
  const [error, setError] = useState("");
  const keyTimerRef = useRef(null);

  useEffect(() => {
    let alive = true;
    apiGet("/api/curtain")
      .then((d) => {
        if (!alive || !d) return;
        setStatus((prev) => ({ ...prev, ...d }));
        if (typeof d.percent === "number") setDraft(d.percent);
        if (d.needsCalibration) setShowCalibrate(true);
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
    if (live.needsCalibration) setShowCalibrate(true);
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

  const sendCalibrate = async (payload) => {
    setError("");
    setBusyCalibrate(true);
    try {
      const res = await apiSend("/api/curtain/calibrate", "POST", payload);
      if (res?.status) setStatus((prev) => ({ ...prev, ...res.status }));
    } catch (err) {
      setError(err.message || "Hiệu chuẩn thất bại.");
    } finally {
      setBusyCalibrate(false);
    }
  };

  const sliderDisabled = busyCalibrate || (status.known && !status.online);
  const calibrateDisabled = busyCalibrate || !status.known || !status.online || status.moving;

  let note = "";
  if (status.known && !status.online) note = "Thiết bị mất kết nối";
  else if (status.timedOut) note = "Hết thời gian chờ thiết bị phản hồi";
  else if (status.moving) note = "Đang di chuyển...";
  else if (status.pending) note = "Đang chờ thiết bị...";
  else if (status.needsCalibration) note = "Cần hiệu chuẩn mốc 0%";
  else if (!status.known) note = "Chưa nhận trạng thái từ thiết bị";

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
        <span>Độ mở {status.known || dragging ? `${draft}%` : "__%"}</span>
        <button type="button" className="linkbtn" onClick={() => setShowCalibrate((v) => !v)}>
          {showCalibrate ? "Ẩn hiệu chuẩn" : "Hiệu chuẩn"}
        </button>
      </div>
      {note && <p className="muted" style={{ margin: "4px 0 0" }}>{note}</p>}
      {error && <p style={{ color: "#c0392b", margin: "4px 0 0" }}>{error}</p>}

      {showCalibrate && (
        <div style={{ marginTop: 10, paddingTop: 8, borderTop: "1px solid #ddd" }}>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <button type="button" className="btn" disabled={calibrateDisabled} onClick={() => sendCalibrate({ action: "jog", steps: -500 })}>-500</button>
            <button type="button" className="btn" disabled={calibrateDisabled} onClick={() => sendCalibrate({ action: "jog", steps: -100 })}>-100</button>
            <button type="button" className="btn" disabled={calibrateDisabled} onClick={() => sendCalibrate({ action: "jog", steps: 100 })}>+100</button>
            <button type="button" className="btn" disabled={calibrateDisabled} onClick={() => sendCalibrate({ action: "jog", steps: 500 })}>+500</button>
            <button type="button" className="btn primary" disabled={calibrateDisabled} onClick={() => sendCalibrate({ action: "set_zero" })}>Đặt mốc 0%</button>
          </div>
        </div>
      )}
    </Card>
  );
}

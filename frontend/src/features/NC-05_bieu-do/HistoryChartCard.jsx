// NC-05 (K' Vớn): biểu đồ lịch sử nhiệt độ/độ ẩm (1 giờ / 24 giờ / 7 ngày); hỗ trợ đường dự báo NC-11 (Tùng)
import { useEffect, useRef, useState } from "react";
import Chart from "chart.js/auto";
import Card from "../../components/Card";
import { apiGet } from "../../lib/api";

const TABS = [
  ["1h", "1 giờ"],
  ["24h", "24 giờ"],
  ["7d", "7 ngày"],
];

function formatLabel(ts, range) {
  const d = new Date(ts);
  if (range === "7d") {
    return d.toLocaleString("vi-VN", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  }
  return d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
}

export default function HistoryChartCard() {
  const [range, setRange] = useState("24h");
  const [items, setItems] = useState([]);
  const [forecast, setForecast] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const canvasRef = useRef(null);
  const chartRef = useRef(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError("");
    apiGet(`/api/readings?range=${range}`)
      .then((data) => {
        if (!alive) return;
        setItems(Array.isArray(data.items) ? data.items : []);
        setForecast(Array.isArray(data.forecast) ? data.forecast : []);
      })
      .catch((err) => alive && setError(err.message || "Không tải được dữ liệu biểu đồ"))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [range]);

  useEffect(() => {
    chartRef.current?.destroy();
    chartRef.current = null;
    if (loading || error || items.length === 0 || !canvasRef.current) return;

    const validForecast = forecast.filter((p) => typeof p?.ts === "number" && typeof p?.temperature === "number");
    const labels = [
      ...items.map((p) => formatLabel(p.ts, range)),
      ...validForecast.map((p) => formatLabel(p.ts, range)),
    ];
    const padNulls = validForecast.map(() => null);

    const datasets = [
      {
        label: "Nhiệt độ (°C)",
        data: [...items.map((p) => p.temperature), ...padNulls],
        yAxisID: "yTemp",
        borderColor: "#e8730c",
        backgroundColor: "rgba(232, 115, 12, 0.12)",
        tension: 0.25,
        pointRadius: 2,
        spanGaps: false,
      },
      {
        label: "Độ ẩm (%)",
        data: [...items.map((p) => p.humidity), ...padNulls],
        yAxisID: "yHum",
        borderColor: "#2563eb",
        backgroundColor: "rgba(37, 99, 235, 0.1)",
        tension: 0.25,
        pointRadius: 2,
        spanGaps: false,
      },
    ];

    // Neo điểm đầu đường dự báo NC-11 tại điểm thực tế cuối cùng để hai đường nối liền mạch
    if (validForecast.length > 0) {
      const lastActualTemp = items[items.length - 1]?.temperature ?? null;
      const forecastSeries = [
        ...items.slice(0, -1).map(() => null),
        lastActualTemp,
        ...validForecast.map((p) => p.temperature),
      ];
      datasets.push({
        label: "Dự báo nhiệt độ (°C)",
        data: forecastSeries,
        yAxisID: "yTemp",
        borderColor: "#e8730c",
        borderDash: [6, 4],
        tension: 0.25,
        pointRadius: 2,
        spanGaps: false,
      });
    }

    chartRef.current = new Chart(canvasRef.current, {
      type: "line",
      data: { labels, datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: "index", intersect: false },
        scales: {
          yTemp: {
            type: "linear",
            position: "left",
            title: { display: true, text: "°C" },
          },
          yHum: {
            type: "linear",
            position: "right",
            min: 0,
            max: 100,
            grid: { drawOnChartArea: false },
            title: { display: true, text: "%" },
          },
        },
      },
    });

    return () => {
      chartRef.current?.destroy();
      chartRef.current = null;
    };
  }, [items, forecast, range, loading, error]);

  return (
    <Card title="Lịch sử và dự báo nhiệt độ" className="grow">
      <div className="tabs">
        {TABS.map(([key, label]) => (
          <button key={key} type="button" className={range === key ? "on" : ""} onClick={() => setRange(key)}>
            {label}
          </button>
        ))}
      </div>
      {loading && <div className="chartbox">Đang tải dữ liệu...</div>}
      {!loading && error && <div className="chartbox" style={{ color: "#c0392b" }}>{error}</div>}
      {!loading && !error && items.length === 0 && (
        <div className="chartbox">Chưa có dữ liệu trong khoảng {range}</div>
      )}
      {!loading && !error && items.length > 0 && (
        <div style={{ position: "relative", height: 240, marginTop: 8 }}>
          <canvas ref={canvasRef} />
        </div>
      )}
    </Card>
  );
}

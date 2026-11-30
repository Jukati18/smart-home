// NC-04 (Việt): gom nhiệt độ/độ ẩm (đến mỗi 5 giây) thành TRUNG BÌNH MỖI PHÚT rồi ghi collection readings
// Ý tưởng: giữ tổng + số lần đo của phút hiện tại; sang phút mới thì tính trung bình, ghi DB, làm lại từ đầu
import { getDb } from "../../db/mongo.js";

let bucket = null;           // phút hiện tại (số phút tính từ 1970)
let sumT = 0, sumH = 0, n = 0;

export async function addReading({ temperature, humidity, ts }) {
    const minute = Math.floor(ts / 60000);          // 60000 ms = 1 phút
    if (bucket !== null && minute !== bucket) await flush(); // sang phút mới -> ghi phút cũ
    bucket = minute;
    sumT += temperature; sumH += humidity; n++;
}

async function flush() {
    if (n === 0) return;
    // Chụp giá trị rồi reset NGAY, tránh mất/đếm trùng nếu có tin mới đến trong lúc đang ghi DB
    const doc = {
        ts: new Date(bucket * 60000),               // mốc đầu phút, kiểu Date (time-series bắt buộc)
        meta: { sensor: "dht22" },
        temperature: +(sumT / n).toFixed(1),
        humidity: +(sumH / n).toFixed(1),
    };
    sumT = 0; sumH = 0; n = 0;
    try { await getDb().collection("readings").insertOne(doc); }
    catch (e) { console.error("[NC-04] ghi readings lỗi:", e.message); }
}
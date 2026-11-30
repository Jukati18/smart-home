// Kết nối MongoDB Atlas, dùng chung cho cả nhóm. NC-04 (Việt)
// Người khác lấy DB bằng: import { getDb } from "../../db/mongo.js"
import { MongoClient } from "mongodb";
import { config } from "../config.js";

let db; // giữ kết nối để dùng lại, không mở kết nối mới mỗi lần

export async function connectDb() {
    const client = new MongoClient(config.mongo.uri);
    await client.connect();
    db = client.db(config.mongo.dbName);
    await ensureCollections();
    console.log("[DB] đã kết nối MongoDB Atlas");
    return db;
}

export function getDb() {
    if (!db) throw new Error("DB chưa kết nối, hãy gọi connectDb() trước");
    return db;
}

// Tạo collection nếu chưa có (chạy mỗi lần khởi động, có rồi thì bỏ qua)
async function ensureCollections() {
    const names = (await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name);

    if (!names.includes("readings")) {
        // Time-series: timeField = cột thời gian (bắt buộc kiểu Date),
        // metaField = thông tin mô tả nguồn đo, granularity = mức gom dữ liệu (ta ghi mỗi phút)
        await db.createCollection("readings", {
            timeseries: { timeField: "ts", metaField: "meta", granularity: "minutes" },
        });
    }
    if (!names.includes("events")) await db.createCollection("events");
    // Index giảm dần theo thời gian: truy vấn "sự kiện mới nhất" nhanh
    await db.collection("events").createIndex({ ts: -1 });
}
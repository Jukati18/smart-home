// NC-08 (Tùng): gọi Gemini API. Key chỉ nằm ở backend (.env), frontend không bao giờ gọi Gemini trực tiếp
import { GoogleGenAI } from "@google/genai";
import { config } from "../../config.js";

const TIMEOUT_MS = 15000; // quá 15 giây thì bỏ, báo người dùng thử lại

let ai = null; // tạo khi cần, để backend vẫn chạy được khi chưa có key

export const isGeminiConfigured = () => Boolean(config.gemini.apiKey);

// contents: [{ role: "user" | "model", parts: [...] }]
// tools: danh sách function declaration (không truyền = chỉ sinh chữ, ví dụ khi tóm tắt)
export async function generate(contents, { systemInstruction, tools } = {}) {
    if (!ai) ai = new GoogleGenAI({ apiKey: config.gemini.apiKey });
    return ai.models.generateContent({
        model: config.gemini.model,
        contents,
        config: {
            systemInstruction,
            tools: tools ? [{ functionDeclarations: tools }] : undefined,
            abortSignal: AbortSignal.timeout(TIMEOUT_MS),
        },
    });
}

// Đổi lỗi Gemini thành mã HTTP + câu báo lỗi tiếng Việt cho người dùng
export function describeGeminiError(e) {
    if (e?.name === "TimeoutError" || e?.name === "AbortError") {
        return { status: 502, error: "Trợ lý phản hồi quá lâu, bạn thử lại nhé." };
    }
    if (e?.status === 429) {
        return { status: 429, error: "Trợ lý đã dùng hết lượt miễn phí của Gemini, thử lại sau ít phút." };
    }
    if (e?.status === 400 || e?.status === 401 || e?.status === 403) {
        return { status: 502, error: "Không gọi được Gemini: kiểm tra GEMINI_API_KEY và GEMINI_MODEL trong backend/.env." };
    }
    return { status: 502, error: "Trợ lý đang bận, bạn thử lại sau." };
}

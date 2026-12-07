# Kịch bản thu âm dữ liệu NC-01 (nhận lệnh giọng nói offline)

Theo `plan_NC-01.md` (bản 07/12/2026). Có **2 phần**:

- **Phần I:** mỗi người đọc **160 mẫu**, mỗi mẫu dài 1 giây. **Cả 3 người** đều đọc trọn.
- **Phần II:** **cả nhóm** ghi âm liên tục khoảng 15–20 phút, sau đó cắt thành đoạn 1 giây.

## Tổng quan nhãn

| Nhãn | Nội dung | STT (mỗi người) | Số mẫu mỗi người | × 3 người |
|---|---|---|---|---|
| `bat_den` | Lệnh "Bật đèn" | 01–35 | 35 | 105 |
| `tat_den` | Lệnh "Tắt đèn" | 36–70 | 35 | 105 |
| `doi_mau` | Lệnh "Đổi màu" | 71–105 | 35 | 105 |
| `unknown` | **Tiếng người nói nhưng không phải lệnh**: từ bẫy, câu nói thường | 106–131, 151–160 | 36 | 108 |
| `noise` | **Tiếng nền không có lời nói**: im lặng, quạt, bàn phím, ho, cười… | 132–150 | 19 | 57 |
| **Cộng phần I** | | | **160** | **480** |
| `unknown` + `noise` từ phần II | Ghi âm liên tục, cắt 1 s | – | – | khoảng 1.000–2.000 |

**Vì sao tách `unknown` khỏi `noise`:**
- Lớp cuối của model (softmax) buộc tổng xác suất các nhãn bằng 1.
- Nếu không có nhãn riêng cho "tiếng người nói không phải lệnh", thì khi có người nói chuyện, model buộc phải xếp âm thanh đó vào một trong 3 lệnh, và LED sẽ tự đổi.
- Mục tiêu: ít nhất **60–70 %** số mẫu không phải lệnh là tiếng người (`unknown`).

---

## Chuẩn bị trước buổi thu

**Thiết bị**
- Dùng chung **một bộ mic INMP441** nối với ESP32-S3, nạp `firmware/tools/recorder/recorder.ino`.
- Cắm vào **cổng USB gốc** của board (cổng có chữ "USB", bật *USB CDC On Boot: Enabled*) để truyền nhanh.
- Chỉ có cổng UART/COM thì đặt **921600 baud**.

**Phòng**
- Đặt mic ở vị trí cố định, **xa quạt**.
- Dán băng dính đánh dấu sẵn khoảng cách **30 cm**, **1 m**, **2 m** trên sàn hoặc bàn.

**Lệnh chạy** (trên laptop, trong `firmware/tools/nc01_train/`)

```bash
# Phần I: thu theo nhãn, bắt đầu từ STT 1
python record.py --label bat_den --speaker tung --start 1

# Phần II: ghi âm liên tục
python record.py --continuous --minutes 15 --name tv_01
```

`--speaker`: dùng `tung`, `viet` hoặc `von` (giọng TTS: `tts`). Tên này dùng để chia tập test theo người nói, nên **mỗi người luôn giữ đúng một tên**.

**Khi thu**
- Bấm Enter, chờ đếm ngược xong rồi mới nói.
- Nói **một lần** trong 2 giây thu (vòng LED **đỏ** là đang thu).
- Nghe lại; nếu bị cắt mất chữ, bị lẫn tiếng động lạ hoặc nói sai thì **thu lại ngay**.

---

# Phần I: mỗi người đọc 160 mẫu

## Nhóm 1: Nhãn `bat_den` (35 mẫu)

**Mục tiêu:** bắt trọn âm bật của chữ "Bật" và thanh huyền của chữ "đèn" trong mọi ngữ cảnh.

| STT | Số mẫu | Khoảng cách | Kiểu giọng & tốc độ | Nội dung / cách thực hiện |
|---|---|---|---|---|
| 01–05 | 5 | Gần (30 cm) | Giọng chuẩn, tốc độ vừa | Đọc rõ ràng: "Bật đèn" |
| 06–10 | 5 | Gần (30 cm) | Nói nhanh, dứt khoát | Đọc nhanh gọn: "Bật đèn!" |
| 11–15 | 5 | Gần (30 cm) | Nói chậm, kéo dài | Đọc chậm rãi: "Bậttt đènnn" |
| 16–20 | 5 | Trung bình (1 m) | Giọng tự nhiên, hơi trầm | Nói như ra lệnh bình thường: "Bật đèn" |
| 21–25 | 5 | Trung bình (1 m) | Giọng cao, âm lượng lớn | Nói to rõ: "Bật đèn" |
| 26–30 | 5 | Trung bình (1 m) | Nói nhỏ / thì thầm ban đêm | Nói nhỏ nhẹ nhưng rõ âm gió: "Bật đèn" |
| 31–35 | 5 | Xa (2 m) | Hướng đầu lệch góc 45° so với mic | Nói to hướng ra chỗ khác: "Bật đèn" |

## Nhóm 2: Nhãn `tat_den` (35 mẫu)

**Mục tiêu:** phân biệt rõ "Tắt" (thanh sắc) với "Bật" (thanh nặng), để model không nhầm hai lệnh ngược nhau.

| STT | Số mẫu | Khoảng cách | Kiểu giọng & tốc độ | Nội dung / cách thực hiện |
|---|---|---|---|---|
| 36–40 | 5 | Gần (30 cm) | Giọng chuẩn, tốc độ vừa | Đọc rõ ràng: "Tắt đèn" |
| 41–45 | 5 | Gần (30 cm) | Nói nhanh, ngắt âm mạnh | Đọc dứt khoát: "Tắt đèn!" |
| 46–50 | 5 | Gần (30 cm) | Nói mệt mỏi / buồn ngủ | Giọng hơi hạ tông cuối câu: "Tắt đèn..." |
| 51–55 | 5 | Trung bình (1 m) | Giọng tự nhiên, tốc độ vừa | Đọc bình thường: "Tắt đèn" |
| 56–60 | 5 | Trung bình (1 m) | Nói to, nhấn mạnh chữ "Tắt" | Nhấn âm đầu: "TẮT đèn" |
| 61–65 | 5 | Trung bình (1 m) | Nói nhỏ / thì thầm | Nói khẽ: "Tắt đèn" |
| 66–70 | 5 | Xa (2 m) | Quay lưng hoặc lệch góc 90° | Nói vọng lại từ xa: "Tắt đèn" |

## Nhóm 3: Nhãn `doi_mau` (35 mẫu)

**Mục tiêu:** nhận đúng cụm "Đổi màu" (thanh hỏi + thanh huyền), không nhầm với các từ có vần "âu/àu".

| STT | Số mẫu | Khoảng cách | Kiểu giọng & tốc độ | Nội dung / cách thực hiện |
|---|---|---|---|---|
| 71–75 | 5 | Gần (30 cm) | Giọng chuẩn, tốc độ vừa | Đọc rõ ràng: "Đổi màu" |
| 76–80 | 5 | Gần (30 cm) | Nói nhanh, nối âm | Đọc lướt nhanh: "Đổi màu" |
| 81–85 | 5 | Gần (30 cm) | Giọng hỏi / lên tông cuối | Đọc như câu hỏi: "Đổi màu?" |
| 86–90 | 5 | Trung bình (1 m) | Giọng tự nhiên, tốc độ vừa | Đọc bình thường: "Đổi màu" |
| 91–95 | 5 | Trung bình (1 m) | Nhấn mạnh chữ "Đổi" | Đọc dứt khoát: "ĐỔI màu" |
| 96–100 | 5 | Trung bình (1 m) | Nói nhỏ, âm lượng thấp | Nói nhẹ: "Đổi màu" |
| 101–105 | 5 | Xa (2 m) | Có tiếng ồn nền nhẹ (quạt/nhạc nhỏ) | Nói to từ xa: "Đổi màu" |

## Nhóm 4: Nhãn `unknown`: tiếng người nói không phải lệnh (36 mẫu)

**Mục tiêu:** dạy model rằng **có tiếng người chưa chắc đã là lệnh**. Nhờ vậy vòng LED không tự bật/tắt khi bạn nói chuyện điện thoại, xem TV hoặc khi thầy hỏi vấn đáp cạnh mạch.

Nói ở khoảng cách 30 cm – 1 m, giọng tự nhiên, trừ khi có ghi chú khác.

### A. Từ khoá bẫy (hard negatives, 20 mẫu)

Chứa một nửa từ khoá hoặc phát âm gần giống, để model học cách loại trừ.

| STT | Số mẫu | Nội dung |
|---|---|---|
| 106–108 | 3 | "Bật quạt" / "Bật nhạc" / "Bật máy lạnh" |
| 109–111 | 3 | "Tắt quạt" / "Tắt tivi" / "Tắt máy" |
| 112–114 | 3 | "Đổi bài" / "Đổi kênh" / "Đổi kiểu" |
| 115–117 | 3 | "Màu đỏ" / "Màu xanh" / "Màu vàng" |
| 118–120 | 3 | "Cái đèn" / "Đèn sáng quá" / "Tối quá" |
| 121–125 | 5 | Từ phát âm na ná: "Bắt đền", "Đất đai", "Đau đầu", "Tất niên", "Mất tiền" |

### B. Câu nói tự nhiên (6 mẫu)

| STT | Số mẫu | Nội dung |
|---|---|---|
| 126–128 | 3 | Đọc một đoạn tin tức bất kỳ. Mỗi mẫu ghi 1 lần, câu khác nhau |
| 129–131 | 3 | Câu cảm thán ngắn: "Alo nghe rõ không", "Mấy giờ rồi nhỉ", "Trời ơi nóng quá" |

### C. Lệnh của thiết bị khác trong phòng và câu gần nghĩa (10 mẫu, mới thêm)

Các câu này **dễ được nói trong chính căn phòng** (quạt CB-02, rèm CB-03), và rất giống lệnh thật về nghĩa hoặc về âm.

| STT | Số mẫu | Nội dung |
|---|---|---|
| 151 | 1 | "Mở rèm" |
| 152 | 1 | "Đóng rèm" |
| 153 | 1 | "Bật lên" |
| 154 | 1 | "Tắt đi" |
| 155 | 1 | "Đổi đi" |
| 156 | 1 | "Đèn đâu" |
| 157 | 1 | "Màu gì" |
| 158 | 1 | "Mở quạt" |
| 159 | 1 | "Bật tivi lên" |
| 160 | 1 | "Tắt hết đi" |

STT 151–160 được đánh số **sau** nhóm 5 để giữ nguyên số thứ tự cũ (01–150) của kịch bản.

## Nhóm 5: Nhãn `noise`: tiếng nền không có lời nói (19 mẫu)

**Mục tiêu:** model học mức nhiễu nền và các tiếng động thường gặp. **Không nói gì** trong lúc thu các mẫu này.

### D. Âm thanh từ người nhưng không phải lời nói (4 mẫu)

| STT | Số mẫu | Nội dung |
|---|---|---|
| 132–135 | 4 | Tiếng cười, tiếng ho, tiếng hắng giọng, tiếng thở dài |

### E. Âm thanh môi trường và cơ học (15 mẫu)

| STT | Số mẫu | Nội dung |
|---|---|---|
| 136–139 | 4 | Im lặng hoàn toàn trong phòng (để model học mức nhiễu nền tĩnh của mic INMP441) |
| 140–142 | 3 | Tiếng gió quạt thổi lướt qua chỗ đặt mic |
| 143–145 | 3 | Tiếng gõ bàn phím cơ và click chuột liên tục |
| 146–148 | 3 | Tiếng vỗ tay, búng tay, hoặc gõ nhẹ lên mặt bàn đặt mạch |
| 149–150 | 2 | Nhạc **không lời** phát ở âm lượng vừa |

Giọng nói phát từ TV/điện thoại **không** nằm ở đây: nó là tiếng người, nên thuộc `unknown` và được thu ở phần II.

---

# Phần II: ghi âm liên tục (cả nhóm, khoảng 15–20 phút)

**Mục đích:** có thật nhiều mẫu `unknown` và `noise` mà không phải bấm thu từng mẫu. Đây là cách hiệu quả nhất để đạt bài thử "30 phút bật TV và nói chuyện, LED tự đổi không quá 1 lần".

`record.py` ghi một file WAV dài. Sau đó `dataset.py` tự cắt thành đoạn 1 s, bước nhảy 0,5 s:
- đoạn có tiếng nói (VAD mở) → `unknown`;
- đoạn im lặng (VAD đóng) → `noise`.

| Mã file (`--name`) | Thời lượng | Nội dung | **Không được** |
|---|---|---|---|
| `talk_01` | 5 phút | Cả nhóm nói chuyện tự do quanh mạch (bàn bài, kể chuyện), đứng ở các khoảng cách khác nhau | Nói "bật đèn", "tắt đèn", "đổi màu" |
| `tv_01` | 5 phút | Phát video/tin tức/podcast **tiếng Việt** từ điện thoại hoặc laptop, âm lượng vừa, cách mic khoảng 1–2 m | Video có câu "bật đèn"… |
| `read_01` | 3 phút | Một người đọc to một bài báo bất kỳ | – |
| `music_01` | 2 phút | Nhạc **có lời** tiếng Việt, âm lượng vừa | – |
| `room_01` | 3 phút | Phòng im lặng, sau đó bật quạt CB-02 chạy | Nói chuyện |
| `desk_01` | 2 phút | Gõ phím, click chuột, đặt cốc, kéo ghế | Nói chuyện |

- Nếu lỡ có ai nói đúng 3 câu lệnh trong lúc ghi thì **ghi lại phút thứ mấy** để cắt bỏ đoạn đó.
- Muốn thêm dữ liệu thì cứ ghi thêm file mới (`talk_02`, `tv_02`…), không giới hạn.

---

# Phần III (tuỳ chọn): giọng TTS tiếng Việt

Mục đích là có thêm "người nói" khác ngoài nhóm cho **3 lệnh**.

1. Tạo file âm thanh "Bật đèn", "Tắt đèn", "Đổi màu" bằng vài giọng TTS tiếng Việt (nam, nữ, Bắc, Nam), mỗi giọng một vài tốc độ.
2. **Phát qua loa**, đặt loa cách mic 30 cm và 1 m, rồi **thu lại bằng INMP441** với `--speaker tts`. Không đưa file TTS thẳng vào tập train: âm thanh phải đi qua mic thật để giống lúc chạy.
3. Mẫu TTS chỉ dùng để **train**, không dùng để đánh giá (tập test chỉ gồm giọng người thật).

---

## Sau buổi thu

- [ ] Nghe nhanh từng nhãn, xoá mẫu hỏng: bị cắt chữ, nói sai, lẫn tiếng động lạ.
- [ ] Ghi vào `checklist.md`:
  - số mẫu theo nhãn và theo người;
  - tổng thời lượng phần II;
  - tỉ lệ `unknown` / (`unknown` + `noise`), mục tiêu ≥ 60–70 %.
- [ ] **Không** commit thư mục `voice_data/`, vì đây là giọng nói thật của các thành viên. Thêm `voice_data/` vào `.gitignore` trước buổi thu (Bước 2 của plan).

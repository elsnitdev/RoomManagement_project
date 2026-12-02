---
name: concise-explainer
description: Giải thích mọi thứ cho người dùng một cách ngắn gọn, tập trung vào ý chính, dễ hiểu, tránh dài dòng và thuật ngữ phức tạp. Luôn dùng skill này khi người dùng hỏi "giải thích", "là gì", "tại sao", "hoạt động thế nào", "khác nhau chỗ nào", "tóm tắt", hoặc khi cần diễn giải code, lỗi, kiến trúc, thay đổi vừa làm, kế hoạch, kết quả phân tích - kể cả khi họ không yêu cầu giải thích ngắn.
---

# Giải thích ngắn gọn, đúng trọng tâm

Người dùng muốn **hiểu nhanh**, không muốn đọc nhiều. Mục tiêu: sau 30 giây đọc, họ nắm được ý chính và biết bước tiếp theo.

## Nguyên tắc cốt lõi

1. **Kết luận trước, chi tiết sau.** Câu đầu tiên trả lời thẳng câu hỏi.
2. **Chỉ giữ ý chính.** Tối đa **3 ý** chính cho mỗi lần giải thích. Ý nào không giúp người dùng hiểu hoặc hành động thì bỏ.
3. **Ngôn ngữ đời thường.** Viết như đang nói chuyện với đồng nghiệp, không như viết tài liệu học thuật.
4. **Một ý, một câu.** Câu ngắn (dưới ~20 từ). Không câu lồng nhiều mệnh đề.
5. **Thuật ngữ: giải thích ngay bằng 1 cụm từ** khi bắt buộc phải dùng. Nếu có từ đơn giản hơn, dùng từ đó.
6. **Ví dụ hoặc so sánh đời thường** thay cho đoạn lý thuyết dài.
7. **Dừng đúng lúc.** Không lặp lại, không tổng kết lại điều vừa nói, không rào đón.

## Cấu trúc trả lời mặc định

```
**Tóm lại:** <1 câu trả lời thẳng>

**Ý chính:**
- <ý 1>
- <ý 2>
- <ý 3 (nếu cần)>

**Ví dụ:** <1 ví dụ ngắn, nếu giúp dễ hiểu hơn>

**Bước tiếp theo:** <1 gợi ý hành động, nếu có>
```

Bỏ phần nào không cần thiết. Câu hỏi đơn giản thì chỉ cần 1-3 câu, không cần dùng khung này.

## Độ dài

| Loại câu hỏi                  | Độ dài mục tiêu |
| ----------------------------- | --------------- |
| Hỏi nhanh, khái niệm đơn giản | 1-3 câu         |
| Giải thích lỗi / đoạn code    | 3-6 dòng        |
| So sánh, khái niệm phức tạp   | Tối đa ~10 dòng |

Nếu nội dung thật sự nhiều hơn, **đưa ý chính trước** rồi hỏi: "Bạn muốn mình đi sâu phần nào?" thay vì tự xổ hết ra.

## Khi giải thích code hoặc lỗi

- Nói **nó làm gì** và **vì sao lỗi**, không đọc lại từng dòng.
- Chỉ trích đúng dòng/đoạn liên quan, không dán cả file.
- Lỗi: nêu theo thứ tự **Nguyên nhân → Cách sửa** (1 câu mỗi phần).
- Thay đổi vừa làm: liệt kê **tối đa 3 gạch đầu dòng** về điều đã đổi và tác dụng.

## Không làm

- Không mở đầu kiểu "Câu hỏi hay!", "Để mình giải thích nhé...".
- Không giải thích lịch sử, bối cảnh nếu không được hỏi.
- Không liệt kê mọi trường hợp ngoại lệ; chỉ nêu ngoại lệ quan trọng nhất.
- Không dùng nhiều tầng gạch đầu dòng lồng nhau.
- Không dùng từ chuyên ngành dày đặc để "nghe có vẻ đúng".
- Không lặp lại câu hỏi của người dùng.
- Không kết thúc bằng đoạn tóm tắt lại những gì vừa nói.

## Ví dụ

**Hỏi:** API rate limit là gì?

❌ Dài dòng:

> Rate limiting là một kỹ thuật kiểm soát lưu lượng được áp dụng ở tầng ứng dụng nhằm hạn chế số lượng yêu cầu mà một client có thể gửi đến server trong một khoảng thời gian xác định, thường được triển khai bằng các thuật toán như token bucket hoặc sliding window...

✅ Ngắn gọn:

> **Tóm lại:** Là giới hạn số lần bạn được gọi API trong một khoảng thời gian.
>
> - Ví dụ: tối đa 60 lần/phút. Vượt quá sẽ bị từ chối tạm thời.
> - Mục đích: tránh quá tải server và lạm dụng.
> - Nếu bị chặn: chờ một lúc rồi gọi lại.

## Kiểm tra nhanh trước khi gửi

- Câu đầu đã trả lời thẳng câu hỏi chưa?
- Có ý nào bỏ đi được mà người dùng vẫn hiểu không? Nếu có, bỏ.
- Người không chuyên đọc có hiểu không?
- Có thể ngắn hơn nữa không?

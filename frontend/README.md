# Frontend - RoomManagement

Giao diện web xây dựng bằng React và Vite.

## Cách chạy

```powershell
cd frontend
npm install
npm run dev
```

## Các lệnh khác

```powershell
npm run build    # Build bản production
npm run preview  # Xem trước bản build
```

## Cấu hình API

- Mặc định để trống `VITE_API_BASE_URL`: Vite tự proxy các request `/api` sang backend local tại `http://localhost:5185`.
- Khi deploy tách domain, cấu hình biến `VITE_API_BASE_URL` trỏ tới URL backend (và bật CORS tương ứng ở backend).

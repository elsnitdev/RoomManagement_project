# RoomManagement

Hệ thống quản lý phòng trọ gồm Backend (.NET 10, SQL Server) và Frontend (React, Vite).

## Yêu cầu môi trường

- .NET 10 SDK
- Node.js & npm
- SQL Server
- EF Core CLI (nếu chưa có):

```powershell
dotnet tool install --global dotnet-ef
```

## 1. Cấu hình máy local

Tạo file `backend/src/RoomManagement.API/appsettings.Local.json` (file này đã nằm trong `.gitignore`):

```json
{
  "ConnectionStrings": {
    "RoomManagement": "Server=YOUR_SQL_SERVER;Database=RoomManagement;Trusted_Connection=True;Encrypt=True;TrustServerCertificate=True"
  },
  "Jwt": {
    "SigningKey": "THAY_BANG_CHUOI_BI_MAT_IT_NHAT_32_KY_TU"
  },
  "InitialAdmin": {
    "Password": "MatKhauAdminItNhat12KyTu"
  }
}
```

> `InitialAdmin:Password` chỉ dùng khi database chưa có tài khoản Admin.

## 2. Khởi tạo & cập nhật Database

Chạy từ thư mục gốc của dự án:

```powershell
# Cập nhật database theo các migration mới nhất
dotnet ef database update --project backend/src/RoomManagement.Data --startup-project backend/src/RoomManagement.API

# Xem danh sách migration hiện có
dotnet ef migrations list --project backend/src/RoomManagement.Data --startup-project backend/src/RoomManagement.API

# Tạo migration mới (khi sửa entity/DbContext)
dotnet ef migrations add TenMigration --project backend/src/RoomManagement.Data --startup-project backend/src/RoomManagement.API
```

Nếu cần nạp dữ liệu mẫu để test (chủ trọ, phòng, người thuê, hợp đồng, hóa đơn):

```powershell
dotnet run --project backend/tools/DemoDataTool -- seed
```

Xem thêm các lệnh dữ liệu mẫu tại [backend/tools/DemoDataTool/README.md](backend/tools/DemoDataTool/README.md).

## 3. Chạy dự án

Mở 2 cửa sổ PowerShell ở thư mục gốc:

**Backend** (chạy tại `http://localhost:5185`):

```powershell
# Khuyến nghị: tự bật storage cục bộ cho ảnh/chứng từ rồi chạy API
powershell -ExecutionPolicy Bypass -File backend/scripts/Start-LocalApi.ps1

# Hoặc chạy trực tiếp API (nếu không cần upload ảnh)
dotnet run --project backend/src/RoomManagement.API --launch-profile http
```

**Frontend**:

```powershell
cd frontend
npm install
npm run dev
```

Mở đường dẫn Vite in ra trên terminal (mặc định tự proxy `/api` sang `http://localhost:5185`).

## Tài liệu khác

- [backend/README.md](backend/README.md)
- [frontend/README.md](frontend/README.md)
- [backend/postman/README.md](backend/postman/README.md)

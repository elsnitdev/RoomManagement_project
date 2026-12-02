# Postman Collections

Dùng để test nhanh các API backend khi chạy local (`http://localhost:5185`).

## Cách dùng

1. Chạy migration DB và khởi động API theo hướng dẫn ở [backend/README.md](../README.md).
2. Import `RoomManagement.postman_environment.json` và các file collection cần dùng vào Postman:
   - `RoomManagement.postman_collection.json`: đăng nhập, quản lý tài khoản, duyệt chủ trọ.
   - `RoomManagement.Crud.postman_collection.json`: CRUD khu trọ và phòng.
   - `RoomManagement.Occupancy.postman_collection.json`: luồng hợp đồng và sức chứa phòng.
3. Chọn environment **RoomManagement Local** ở góc trên bên phải (kiểm tra `baseUrl` là `http://localhost:5185`).
4. Điền `adminPassword` trong environment rồi chạy request **Admin login** (hoặc **User login**) để tự động lưu token cho các request tiếp theo.

> Token hết hạn sau 15 phút; nếu gặp `401` chỉ cần chạy lại request login. Nên chạy trên database test vì các request sẽ ghi dữ liệu trực tiếp vào DB.

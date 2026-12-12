# Urban Sole — Hệ thống TMĐT Bán giày Sneaker (Full-stack)

**Đồ án 2** — Website thương mại điện tử bán giày sneaker đa thương hiệu.

## Công nghệ sử dụng
- **Frontend (client/):** React 18, Material UI, Bootstrap, Redux, Chart.js, Socket.IO Client
- **Backend (server/):** Node.js, Express, MongoDB/Mongoose, JWT, Socket.IO, VNPay, Gemini AI (@google/generative-ai)
- **Tài liệu kỹ thuật (docs/):** Phân tích hệ thống, thiết kế CSDL, roadmap, review PDP & kiểm thử

## Hướng dẫn chạy local
1. Cài đặt dependencies:
   `ash
   cd server && npm install
   cd ../client && npm install
   `
2. Sao chép server/.env.example -> server/.env và client/.env.example -> client/.env, sau đó điền cấu hình MongoDB & API keys của bạn.
3. Khởi chạy backend (
pm start trong server/) và frontend (
pm start trong client/).

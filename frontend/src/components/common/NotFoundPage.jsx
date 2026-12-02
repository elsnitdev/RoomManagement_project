import { ArrowLeft, FileSearch, Home } from "lucide-react";
import { Brand } from "../../ui";
import "./notFoundPage.css";

export default function NotFoundPage({
  title = "Không tìm thấy dữ liệu",
  description = "Nội dung bạn đang tìm có thể đã bị xóa, đường dẫn không đúng hoặc bạn không có quyền truy cập.",
  backLabel = "Quay lại trang trước",
  homeLabel = "Về trang tổng quan",
  onBack,
  onHome,
}) {
  function handleBack() {
    if (onBack) {
      onBack();
      return;
    }
    if (window.history.length > 1) {
      window.history.back();
      return;
    }
    if (onHome) onHome();
  }

  return (
    <div className="nf-page" role="alert" aria-live="polite">
      <div className="nf-shell">
        <div className="nf-brand">
          <Brand />
        </div>
        <section className="nf-card">
          <div className="nf-icon-wrap" aria-hidden="true">
            <FileSearch size={34} strokeWidth={1.75} />
          </div>
          <p className="nf-code">404</p>
          <h1 className="nf-title">{title}</h1>
          <p className="nf-description">{description}</p>
          <div className="nf-actions">
            <button
              type="button"
              className="nf-btn nf-btn--primary"
              onClick={handleBack}
            >
              <ArrowLeft size={17} strokeWidth={1.9} aria-hidden="true" />
              <span>{backLabel}</span>
            </button>
            {onHome && (
              <button
                type="button"
                className="nf-btn nf-btn--secondary"
                onClick={onHome}
              >
                <Home size={17} strokeWidth={1.9} aria-hidden="true" />
                <span>{homeLabel}</span>
              </button>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

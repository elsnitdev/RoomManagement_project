import { createContext, useContext, useEffect } from "react";
import { isNotFoundError } from "../utils/isNotFoundError";

const noop = () => {};

export const NotFoundContext = createContext({
  reportNotFound: noop,
  clearNotFound: noop,
});

export function useNotFound() {
  return useContext(NotFoundContext);
}

export function useReportNotFound(
  error,
  { title, description, backLabel, backPath } = {},
) {
  const { reportNotFound } = useNotFound();
  const notFound = isNotFoundError(error);
  const message = error?.message;

  useEffect(() => {
    if (!notFound) return;
    reportNotFound({
      title,
      description:
        description ||
        message ||
        "Dữ liệu bạn đang tìm không tồn tại, đã bị xóa hoặc bạn không có quyền truy cập.",
      backLabel,
      backPath,
    });
  }, [
    notFound,
    title,
    description,
    message,
    backLabel,
    backPath,
    reportNotFound,
  ]);

  return notFound;
}

import { isDrawingError } from "@/lib/drawing-errors";

export function hasCode(code: string) {
  return (error: unknown) => isDrawingError(error) && error.code === code;
}

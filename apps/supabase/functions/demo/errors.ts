/**
 * The demo API answers with restful-api.dev's error envelope rather than this
 * repo's usual `{ error: "<message>" }`, because it exists to mirror that
 * API's contract. Nothing outside `functions/demo/` should use this.
 */
export type ErrorBody = {
  error: string;
  message: string;
  statusCode: number;
};

/** Symbolic names, doubling as the vocabulary `?status=NOT_FOUND` accepts. */
export const STATUS_NAMES: Readonly<Record<number, string>> = {
  400: "BAD_REQUEST",
  401: "UNAUTHORIZED",
  403: "FORBIDDEN",
  404: "NOT_FOUND",
  405: "METHOD_NOT_ALLOWED",
  409: "CONFLICT",
  413: "PAYLOAD_TOO_LARGE",
  415: "UNSUPPORTED_MEDIA_TYPE",
  422: "VALIDATION_ERROR",
  429: "TOO_MANY_REQUESTS",
  500: "INTERNAL_SERVER_ERROR",
  501: "NOT_IMPLEMENTED",
  502: "BAD_GATEWAY",
  503: "SERVICE_UNAVAILABLE",
  504: "GATEWAY_TIMEOUT",
  507: "INSUFFICIENT_STORAGE",
};

const DEFAULT_MESSAGES: Readonly<Record<number, string>> = {
  400: "The request could not be understood.",
  401: "Missing or invalid credentials.",
  403: "You do not have access to this resource.",
  404: "The requested resource was not found.",
  405: "That method is not allowed on this resource.",
  409: "The request conflicts with the current state.",
  413: "The request body is too large.",
  415: "That content type is not supported.",
  422: "The request body failed validation.",
  429: "Too many requests.",
  500: "Something went wrong.",
  501: "That is not implemented.",
  502: "The upstream service returned an error.",
  503: "The service is unavailable.",
  504: "The upstream service timed out.",
  507: "This store has reached its capacity limit.",
};

export function statusName(status: number): string {
  return STATUS_NAMES[status] ?? "ERROR";
}

export function errorBody(status: number, message?: string): ErrorBody {
  return {
    error: statusName(status),
    message: message ?? DEFAULT_MESSAGES[status] ?? `Request failed with status ${status}.`,
    statusCode: status,
  };
}

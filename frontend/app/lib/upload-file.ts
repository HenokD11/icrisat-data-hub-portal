/** One file's bytes to the draft, with upload progress (fetch cannot report it, XMLHttpRequest can). */
import type { Uploaded } from "./api-types";
import { csrfToken, ensureCsrf, withFreshCsrf } from "./browser-api";
import { ApiError, toApiError } from "./errors";

/** 0 to 1 while the bytes go up; 1 means they arrived and the hub is profiling the file. */
export type Progress = (sent: number) => void;

function put(url: string, file: File, onProgress: Progress): Promise<Uploaded> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Accept", "application/json");
    const token = csrfToken();
    if (token) xhr.setRequestHeader("X-CSRF-Token", token);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.min(event.loaded / event.total, 0.99));
    };
    xhr.upload.onload = () => {
      onProgress(1);
    };
    xhr.onerror = () => {
      reject(new ApiError(0, "network_error", null));
    };
    xhr.onload = () => {
      const response = new Response(xhr.responseText, { status: xhr.status });
      if (xhr.status >= 200 && xhr.status < 300) resolve(response.json() as Promise<Uploaded>);
      else void toApiError(response).then(reject);
    };
    xhr.send(file);
  });
}

/**
 * Upload or replace one file of the draft; a refusal throws an ApiError with the API's code.
 * The token is fetched first: a write without it is refused only after the bytes are sent
 * (up to 200 MB), and that early refusal can look like a lost connection.
 */
export async function uploadFile(datasetId: string, file: File, onProgress: Progress): Promise<Uploaded> {
  const url = `/api/v1/datasets/${datasetId}/draft/files/${encodeURIComponent(file.name)}`;
  await ensureCsrf();
  return withFreshCsrf(() => put(url, file, onProgress));
}

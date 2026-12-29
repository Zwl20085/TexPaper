import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
// Kept in memory, so that the preview still opens without a connection and after an update of the app.
void fetch(workerUrl)
  .then((r) => (r.ok ? r.arrayBuffer() : null))
  .then((b) => {
    if (b) pdfjs.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([b], { type: 'text/javascript' }));
  })
  .catch(() => {});
export { pdfjs };

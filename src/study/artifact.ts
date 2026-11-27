// The same policy is also sent as an HTTP header by the Rust protocol handler.
export const ARTIFACT_CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; frame-src 'none'; worker-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
const NETWORK_GUARD = `<script>(function(){for(const k of ["RTCPeerConnection","webkitRTCPeerConnection","mozRTCPeerConnection","RTCDataChannel"]){try{Object.defineProperty(globalThis,k,{value:undefined,writable:false,configurable:false});}catch{}}})();</script>`;
export function artifactDocument(html: string) {
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${ARTIFACT_CSP}"><meta http-equiv="x-dns-prefetch-control" content="off"><meta name="viewport" content="width=device-width, initial-scale=1">${NETWORK_GUARD}<style>html{color-scheme:dark;background:#000}body{margin:20px;font:15px/1.6 system-ui;background:#000;color:#e5e5e5}button,input,select{font:inherit}svg,canvas{max-width:100%}</style></head><body>${html}</body></html>`;
}

import { createFloorParser } from './s012Protocol.js';

// No host context, credentials, widget state, or storage writes.
self.onmessage = ({ data }) => {
  const parse = createFloorParser(data.vocabulary);
  self.postMessage(data.rows.map(parse));
};

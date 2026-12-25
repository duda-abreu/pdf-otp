const load = self.fetch;
self.fetch = async (url, options) => {
  if (!String(url).endsWith('.traineddata.gz')) return load(url, options);
  const text = await (await load(url + '.json')).json();
  return new Response(Uint8Array.from(atob(text), (c) => c.charCodeAt(0)));
};
importScripts('../vendor/tesseract/worker.min.js');

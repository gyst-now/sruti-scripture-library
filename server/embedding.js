import { env, pipeline } from '@huggingface/transformers';

const model = 'Xenova/bge-small-en-v1.5';
const revision = 'ea104dacec62c0de699686887e3f920caeb4f3e3';
let extractor;

export async function queryVector(question) {
  env.cacheDir = process.env.SCRIPTURE_MODEL_CACHE || '/tmp/sruti-model';
  env.allowLocalModels = Boolean(process.env.SCRIPTURE_MODEL_PATH);
  if (process.env.SCRIPTURE_MODEL_PATH) env.localModelPath = process.env.SCRIPTURE_MODEL_PATH;
  if (!extractor) {
    extractor = pipeline('feature-extraction', model, { revision, dtype: 'q8', device: 'cpu' });
    extractor.catch(() => { extractor = undefined; });
  }
  const extract = await extractor;
  const output = await extract('Represent this sentence for searching relevant passages: ' + question, {
    pooling: 'cls',
    normalize: true,
  });
  const vector = Array.from(output.data);
  if (vector.length !== 384 || !vector.every(Number.isFinite)) throw new Error('Invalid query embedding');
  return JSON.stringify(vector);
}

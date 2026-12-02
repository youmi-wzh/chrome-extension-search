import { matchText } from './matcher';
import { searchSchema } from './protocol';

self.onmessage = (event: MessageEvent<unknown>) => {
  const parsed = searchSchema.safeParse(event.data);
  if (parsed.success) self.postMessage(matchText(parsed.data));
};

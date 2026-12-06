export const enum TerminalChannel {
  Connect = 'terminal:connect', Input = 'terminal:input', Resize = 'terminal:resize',
  Close = 'terminal:close', Event = 'terminal:event',
}
export type TerminalEvent = { type: 'state'; state: 'connecting' | 'connected' | 'closed' | 'error'; message?: string }
  | { type: 'data'; data: string };

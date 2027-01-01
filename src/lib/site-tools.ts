/** Lightweight event bridge: optional tools load only when requested. */
export const SPOTLIGHT_EVENT = 'sdev:spotlight';
export const ASSISTANT_EVENT = 'sdev:assistant';
export const IDE_COMMAND_EVENT = 'sdev:ide-command';
export const IDE_CONTEXT_EVENT = 'sdev:ide-context';
export function openSpotlight() { window.dispatchEvent(new Event(SPOTLIGHT_EVENT)); }
export function openAssistant(prompt = '') { window.dispatchEvent(new CustomEvent(ASSISTANT_EVENT, { detail: prompt })); }
export interface WorkspaceContext { fileName?: string; code?: string; error?: string }
export function sendIdeCommand(command: string) { window.dispatchEvent(new CustomEvent(IDE_COMMAND_EVENT, { detail: command })); }

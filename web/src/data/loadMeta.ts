import raw from './meta.generated.json';

export const checklistVersion = (raw as { version: string }).version;

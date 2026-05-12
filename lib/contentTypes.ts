export type BlockKind = 'animation' | 'interactive' | 'definition' | 'qa' | 'illustration';
export type InsertKind = 'paragraph' | BlockKind;
export type ViewMode = 'editor' | 'preview';
export type DropPosition = 'before' | 'after';
export type ImageItem = {
  id: string;
  name: string;
  url?: string;
  path?: string;
  dataUrl?: string; // Backward compatible fallback for older prototype documents.
  mimeType?: string;
  size?: number;
};
export type ParagraphNode = { id: string; kind: 'paragraph'; text: string };
export type BlockNode = {
  id: string;
  kind: 'block';
  blockKind: BlockKind;
  description: string;
  question: string;
  answer: string;
  images: ImageItem[];
  questionImages: ImageItem[];
  answerImages: ImageItem[];
};
export type DocNode = ParagraphNode | BlockNode;
export type ImageSlot = 'images' | 'questionImages' | 'answerImages';

export type ContentDocument = {
  id: string;
  title: string;
  description: string;
  nodes: DocNode[];
  created_at: string;
  updated_at: string;
};

export type ContentDocumentRow = {
  id: string;
  title: string | null;
  description: string | null;
  content: unknown;
  created_at: string;
  updated_at: string;
};

export function normalizeDocument(row: ContentDocumentRow): ContentDocument {
  return {
    id: row.id,
    title: row.title?.trim() || 'Untitled',
    description: row.description ?? '',
    nodes: Array.isArray(row.content) ? (row.content as DocNode[]) : [],
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

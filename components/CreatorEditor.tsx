'use client';

import { ChangeEvent, DragEvent as ReactDragEvent, ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import katex from 'katex';
import { supabase } from '@/lib/supabaseClient';
import {
  BlockKind,
  BlockNode,
  ContentDocument,
  ContentDocumentRow,
  DocNode,
  DropPosition,
  ImageItem,
  ImageSlot,
  InsertKind,
  ParagraphNode,
  ViewMode,
  normalizeDocument,
} from '@/lib/contentTypes';

type BlockMeta = {
  label: string;
  shortLabel: string;
  toolbarClass: string;
  cardClass: string;
  badgeClass: string;
  placeholder: string;
};

const PARAGRAPH_META = {
  label: 'LaTeX Paragraph',
  shortLabel: 'Paragraph',
  toolbarClass: 'bg-white text-slate-950 hover:bg-slate-100 border-slate-300',
  cardClass: 'bg-white border-slate-200',
  badgeClass: 'bg-slate-200 text-slate-950',
};

const BLOCKS: Record<BlockKind, BlockMeta> = {
  animation: {
    label: 'Animation Block',
    shortLabel: 'Animation',
    toolbarClass: 'bg-yellow-100 text-yellow-950 hover:bg-yellow-200 border-yellow-300',
    cardClass: 'bg-yellow-50 border-yellow-200',
    badgeClass: 'bg-yellow-200 text-yellow-950',
    placeholder: 'Describe the animation you want to generate. Example: Animate the graph of y = x^2 moving upward while explaining the vertex.',
  },
  interactive: {
    label: 'Interactive Block',
    shortLabel: 'Interactive',
    toolbarClass: 'bg-sky-100 text-sky-950 hover:bg-sky-200 border-sky-300',
    cardClass: 'bg-sky-50 border-sky-200',
    badgeClass: 'bg-sky-200 text-sky-950',
    placeholder: 'Describe the interactive activity. Example: Let learners drag sliders for a, b, and c in y = ax^2 + bx + c.',
  },
  definition: {
    label: 'Definition',
    shortLabel: 'Definition',
    toolbarClass: 'bg-green-100 text-green-950 hover:bg-green-200 border-green-300',
    cardClass: 'bg-green-50 border-green-200',
    badgeClass: 'bg-green-200 text-green-950',
    placeholder: 'Write the definition or textbook note. Vietnamese and LaTeX are supported: Định nghĩa đạo hàm $f\'(x)$.',
  },
  qa: {
    label: 'Question / Answer',
    shortLabel: 'Q/A',
    toolbarClass: 'bg-red-100 text-red-950 hover:bg-red-200 border-red-300',
    cardClass: 'bg-red-50 border-red-200',
    badgeClass: 'bg-red-200 text-red-950',
    placeholder: 'Create a question and answer pair.',
  },
  illustration: {
    label: 'Illustration',
    shortLabel: 'Illustration',
    toolbarClass: 'bg-purple-100 text-purple-950 hover:bg-purple-200 border-purple-300',
    cardClass: 'bg-purple-50 border-purple-200',
    badgeClass: 'bg-purple-200 text-purple-950',
    placeholder: 'Describe the illustration. Example: Draw a clean diagram showing the triangle height and base.',
  },
};

function makeId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

function createParagraph(text = ''): ParagraphNode {
  return { id: makeId(), kind: 'paragraph', text };
}

function createBlock(blockKind: BlockKind): BlockNode {
  return {
    id: makeId(),
    kind: 'block',
    blockKind,
    description: '',
    question: '',
    answer: '',
    images: [],
    questionImages: [],
    answerImages: [],
  };
}

function cx(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(' ');
}

const IMAGE_BUCKET = 'document-images';

function safeFileExtension(file: File) {
  const rawExtension = file.name.split('.').pop()?.toLowerCase() || file.type.split('/').pop() || 'png';
  return rawExtension.replace(/[^a-z0-9]/g, '') || 'png';
}

function imageStoragePath(documentId: string, blockId: string, imageId: string, file: File) {
  return `documents/${documentId}/${blockId}/${imageId}.${safeFileExtension(file)}`;
}

function imageSource(image: ImageItem) {
  return image.url || image.dataUrl || '';
}

function renderTextWithLinks(text: string, keyPrefix: string): ReactNode[] {
  const urlPattern = /https?:\/\/[^\s<>\"']+/g;
  const pieces: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = urlPattern.exec(text)) !== null) {
    const rawUrl = match[0];
    const trailingMatch = rawUrl.match(/[.,;:!?)}\]]+$/);
    const trailing = trailingMatch?.[0] ?? '';
    const url = trailing ? rawUrl.slice(0, -trailing.length) : rawUrl;

    if (match.index > lastIndex) {
      pieces.push(<span key={`${keyPrefix}-text-${lastIndex}`}>{text.slice(lastIndex, match.index)}</span>);
    }

    if (url) {
      pieces.push(
        <a
          key={`${keyPrefix}-url-${match.index}`}
          href={url}
          target="_blank"
          rel="noreferrer"
          className="font-semibold text-blue-700 underline decoration-blue-300 underline-offset-2 transition hover:text-blue-900"
        >
          {url}
        </a>,
      );
    }

    if (trailing) {
      pieces.push(<span key={`${keyPrefix}-trailing-${match.index}`}>{trailing}</span>);
    }

    lastIndex = match.index + rawUrl.length;
  }

  if (lastIndex < text.length) {
    pieces.push(<span key={`${keyPrefix}-text-${lastIndex}`}>{text.slice(lastIndex)}</span>);
  }

  return pieces;
}

function plainTextWithBreaks(text: string, keyPrefix = 'plain') {
  return text.split('\n').flatMap((part, index, arr) => {
    const linePieces = renderTextWithLinks(part, `${keyPrefix}-line-${index}`);
    return index < arr.length - 1 ? [...linePieces, <br key={`${keyPrefix}-br-${index}`} />] : linePieces;
  });
}

function LatexText({ text, className = '' }: { text: string; className?: string }) {
  const rendered = useMemo(() => renderLatexText(text), [text]);

  return <div className={cx('leading-8 text-slate-800', className)}>{rendered}</div>;
}

function renderLatexText(text: string): ReactNode[] {
  if (!text.trim()) {
    return [
      <span key="empty" className="text-slate-400">
        Empty
      </span>,
    ];
  }

  const tokenPattern = /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$[^$\n]+?\$)/g;
  const pieces: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenPattern.exec(text)) !== null) {
    const token = match[0];
    if (match.index > lastIndex) {
      const plain = text.slice(lastIndex, match.index);
      pieces.push(<span key={`plain-${lastIndex}`}>{plainTextWithBreaks(plain, `plain-${lastIndex}`)}</span>);
    }

    const isDisplay = token.startsWith('$$') || token.startsWith('\\[');
    const formula = token.startsWith('$$')
      ? token.slice(2, -2)
      : token.startsWith('\\[')
        ? token.slice(2, -2)
        : token.startsWith('\\(')
          ? token.slice(2, -2)
          : token.slice(1, -1);

    try {
      const html = katex.renderToString(formula, {
        displayMode: isDisplay,
        throwOnError: false,
        strict: false,
      });
      pieces.push(
        <span
          key={`math-${match.index}`}
          className={cx(isDisplay ? 'my-3 block overflow-x-auto' : 'inline-block align-baseline')}
          dangerouslySetInnerHTML={{ __html: html }}
        />,
      );
    } catch {
      pieces.push(
        <code key={`bad-math-${match.index}`} className="rounded bg-red-100 px-1.5 py-0.5 text-red-700">
          {token}
        </code>,
      );
    }

    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    pieces.push(<span key={`plain-${lastIndex}`}>{plainTextWithBreaks(text.slice(lastIndex), `plain-${lastIndex}`)}</span>);
  }

  return pieces;
}

function textareaRows(value: string, min = 3) {
  return Math.max(min, value.split('\n').length + 1);
}

type CreatorEditorProps = {
  document: ContentDocument;
  onBack: () => void;
  onDocumentSaved?: (document: ContentDocument) => void;
};

type SaveState = 'saved' | 'saving' | 'error';

export default function CreatorEditor({ document, onBack, onDocumentSaved }: CreatorEditorProps) {
  const [title, setTitle] = useState(document.title || 'Untitled');
  const [description, setDescription] = useState(document.description ?? '');
  const [nodes, setNodes] = useState<DocNode[]>(document.nodes ?? []);
  const [viewMode, setViewMode] = useState<ViewMode>('editor');
  const [cursor, setCursor] = useState<{ paragraphId: string; offset: number } | null>(null);
  const [pendingFocus, setPendingFocus] = useState<{ id: string; offset: number } | null>(null);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ id: string; position: DropPosition } | null>(null);
  const [activeNodeId, setActiveNodeId] = useState<string | null>(null);
  const [undoStack, setUndoStack] = useState<DocNode[][]>([]);
  const [redoStack, setRedoStack] = useState<DocNode[][]>([]);
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [saveError, setSaveError] = useState('');
  const [lastSavedAt, setLastSavedAt] = useState(document.updated_at);
  const paragraphRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});
  const nodesRef = useRef<DocNode[]>(nodes);
  const draggedIdRef = useRef<string | null>(null);
  const skipInitialSaveRef = useRef(true);
  const onDocumentSavedRef = useRef(onDocumentSaved);

  function sameNodeOrder(a: DocNode[], b: DocNode[]) {
    return a.length === b.length && a.every((node, index) => node === b[index]);
  }

  function commitNodes(updater: (current: DocNode[]) => DocNode[]) {
    const current = nodesRef.current;
    const next = updater(current);
    if (next === current || sameNodeOrder(current, next)) return;
    nodesRef.current = next;
    setUndoStack((past) => [...past.slice(-99), current]);
    setRedoStack([]);
    setNodes(next);
  }

  function undoNodes() {
    setUndoStack((past) => {
      if (!past.length) return past;
      const previous = past[past.length - 1];
      const current = nodesRef.current;
      setRedoStack((future) => [current, ...future.slice(0, 99)]);
      nodesRef.current = previous;
      setNodes(previous);
      setCursor(null);
      setActiveNodeId(null);
      return past.slice(0, -1);
    });
  }

  function redoNodes() {
    setRedoStack((future) => {
      if (!future.length) return future;
      const next = future[0];
      const current = nodesRef.current;
      setUndoStack((past) => [...past.slice(-99), current]);
      nodesRef.current = next;
      setNodes(next);
      setCursor(null);
      setActiveNodeId(null);
      return future.slice(1);
    });
  }

  async function saveDocumentSnapshot(titleSnapshot: string, descriptionSnapshot: string, nodesSnapshot: DocNode[]) {
    if (!supabase) return null;

    setSaveState('saving');
    setSaveError('');

    const safeTitle = titleSnapshot.trim() || 'Untitled';
    const { data, error } = await supabase
      .from('content_documents')
      .update({
        title: safeTitle,
        description: descriptionSnapshot,
        content: nodesSnapshot,
      })
      .eq('id', document.id)
      .select('id,title,description,content,created_at,updated_at')
      .single();

    if (error) {
      setSaveState('error');
      setSaveError(error.message);
      return null;
    }

    const savedDocument = normalizeDocument(data as ContentDocumentRow);
    setLastSavedAt(savedDocument.updated_at);
    setSaveState('saved');
    onDocumentSavedRef.current?.(savedDocument);
    return savedDocument;
  }

  async function handleBackToHome() {
    await saveDocumentSnapshot(title, description, nodesRef.current);
    onBack();
  }

  useEffect(() => {
    onDocumentSavedRef.current = onDocumentSaved;
  }, [onDocumentSaved]);

  useEffect(() => {
    const nextNodes = document.nodes ?? [];
    setTitle(document.title || 'Untitled');
    setDescription(document.description ?? '');
    setNodes(nextNodes);
    nodesRef.current = nextNodes;
    setViewMode('editor');
    setCursor(null);
    setPendingFocus(null);
    setDraggedId(null);
    setDropTarget(null);
    setActiveNodeId(null);
    setUndoStack([]);
    setRedoStack([]);
    setSaveState('saved');
    setSaveError('');
    setLastSavedAt(document.updated_at);
    skipInitialSaveRef.current = true;
  }, [document.id]);

  useEffect(() => {
    nodesRef.current = nodes;
  }, [nodes]);

  useEffect(() => {
    if (skipInitialSaveRef.current) {
      skipInitialSaveRef.current = false;
      return;
    }

    const titleSnapshot = title;
    const descriptionSnapshot = description;
    const nodesSnapshot = nodes;

    const timeoutId = window.setTimeout(() => {
      void saveDocumentSnapshot(titleSnapshot, descriptionSnapshot, nodesSnapshot);
    }, 700);

    return () => window.clearTimeout(timeoutId);
  }, [title, description, nodes, document.id]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      const usesShortcutModifier = event.ctrlKey || event.metaKey;
      if (!usesShortcutModifier) return;

      const key = event.key.toLowerCase();
      if (key === 'z' && !event.shiftKey) {
        event.preventDefault();
        undoNodes();
      }

      if (key === 'y' || (key === 'z' && event.shiftKey)) {
        event.preventDefault();
        redoNodes();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [undoStack.length, redoStack.length]);

  useEffect(() => {
    if (!pendingFocus) return;
    const target = paragraphRefs.current[pendingFocus.id];
    if (!target) return;
    target.focus();
    target.setSelectionRange(pendingFocus.offset, pendingFocus.offset);
    setCursor({ paragraphId: pendingFocus.id, offset: pendingFocus.offset });
    setPendingFocus(null);
  }, [pendingFocus, nodes]);

  useEffect(() => {
    if (!cursor) return;
    const stillExists = nodes.some((node) => node.id === cursor.paragraphId && node.kind === 'paragraph');
    if (!stillExists) setCursor(null);
  }, [cursor, nodes]);

  const stats = useMemo(() => {
    const contentBlocks = nodes.filter((node) => node.kind === 'block').length;
    const paragraphs = nodes.filter((node) => node.kind === 'paragraph').length;
    const words = nodes
      .filter((node): node is ParagraphNode => node.kind === 'paragraph')
      .flatMap((node) => node.text.trim().split(/\s+/).filter(Boolean)).length;
    return { contentBlocks, paragraphs, words, totalBlocks: nodes.length };
  }, [nodes]);

  function updateParagraph(id: string, text: string) {
    commitNodes((current) => current.map((node) => (node.id === id && node.kind === 'paragraph' ? { ...node, text } : node)));
  }

  function rememberCursor(id: string, element: HTMLTextAreaElement) {
    setCursor({ paragraphId: id, offset: element.selectionStart ?? element.value.length });
    setActiveNodeId(id);
  }

  function makeNode(kind: InsertKind): DocNode {
    return kind === 'paragraph' ? createParagraph() : createBlock(kind);
  }

  function insertNode(kind: InsertKind) {
    const newNode = makeNode(kind);

    commitNodes((current) => {
      const activeIndex = activeNodeId ? current.findIndex((node) => node.id === activeNodeId) : -1;
      const insertIndex = activeIndex === -1 ? current.length : activeIndex + 1;

      if (newNode.kind === 'paragraph') {
        setPendingFocus({ id: newNode.id, offset: 0 });
      }

      return [...current.slice(0, insertIndex), newNode, ...current.slice(insertIndex)];
    });

    setActiveNodeId(newNode.id);
    if (newNode.kind !== 'paragraph') setCursor(null);
  }


  function updateBlock(id: string, patch: Partial<BlockNode>) {
    commitNodes((current) => current.map((node) => (node.id === id && node.kind === 'block' ? { ...node, ...patch } : node)));
  }

  function deleteNode(id: string) {
    commitNodes((current) => current.filter((node) => node.id !== id));
    setCursor((currentCursor) => (currentCursor?.paragraphId === id ? null : currentCursor));
    setActiveNodeId((currentActiveId) => (currentActiveId === id ? null : currentActiveId));
  }

  async function handleImageInput(id: string, slot: ImageSlot, event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []).filter((file) => file.type.startsWith('image/'));
    event.target.value = '';

    if (!files.length) return;

    if (!supabase) {
      setSaveState('error');
      setSaveError('Connect Supabase before uploading images.');
      return;
    }

    setSaveState('saving');
    setSaveError('');

    for (const file of files) {
      const imageId = makeId();
      const path = imageStoragePath(document.id, id, imageId, file);

      const { error: uploadError } = await supabase.storage.from(IMAGE_BUCKET).upload(path, file, {
        cacheControl: '3600',
        contentType: file.type || undefined,
        upsert: false,
      });

      if (uploadError) {
        setSaveState('error');
        setSaveError(`Image upload failed: ${uploadError.message}`);
        continue;
      }

      const { data } = supabase.storage.from(IMAGE_BUCKET).getPublicUrl(path);
      const image: ImageItem = {
        id: imageId,
        name: file.name,
        path,
        url: data.publicUrl,
        mimeType: file.type,
        size: file.size,
      };

      commitNodes((current) =>
        current.map((node) => {
          if (node.id !== id || node.kind !== 'block') return node;
          return { ...node, [slot]: [...node[slot], image] };
        }),
      );
    }
  }

  async function deleteStoredImages(images: ImageItem[]) {
    const paths = images.map((image) => image.path).filter((path): path is string => Boolean(path));
    if (!supabase || paths.length === 0) return;

    const { error } = await supabase.storage.from(IMAGE_BUCKET).remove(paths);
    if (error) {
      setSaveState('error');
      setSaveError(`Image removed from the document, but storage delete failed: ${error.message}`);
    }
  }

  function removeImage(blockId: string, slot: ImageSlot, imageId: string) {
    let removedImage: ImageItem | null = null;

    commitNodes((current) =>
      current.map((node) => {
        if (node.id !== blockId || node.kind !== 'block') return node;
        removedImage = node[slot].find((image) => image.id === imageId) ?? null;
        return { ...node, [slot]: node[slot].filter((image) => image.id !== imageId) };
      }),
    );

    if (removedImage) {
      void deleteStoredImages([removedImage]);
    }
  }

  function moveImage(blockId: string, slot: ImageSlot, dragImageId: string, targetImageId: string, position: DropPosition) {
    if (dragImageId === targetImageId) return;

    commitNodes((current) =>
      current.map((node) => {
        if (node.id !== blockId || node.kind !== 'block') return node;

        const movingImage = node[slot].find((image) => image.id === dragImageId);
        if (!movingImage) return node;

        const withoutMovingImage = node[slot].filter((image) => image.id !== dragImageId);
        const targetIndex = withoutMovingImage.findIndex((image) => image.id === targetImageId);
        if (targetIndex === -1) return node;

        const insertIndex = position === 'after' ? targetIndex + 1 : targetIndex;
        return {
          ...node,
          [slot]: [...withoutMovingImage.slice(0, insertIndex), movingImage, ...withoutMovingImage.slice(insertIndex)],
        };
      }),
    );

    setActiveNodeId(blockId);
  }

  function startDrag(event: ReactDragEvent<HTMLElement>, id: string) {
    draggedIdRef.current = id;
    setDraggedId(id);
    setActiveNodeId(id);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', id);
  }

  function updateDropTarget(event: ReactDragEvent<HTMLElement>, id: string) {
    const currentDraggedId = draggedIdRef.current ?? draggedId;
    if (!currentDraggedId || currentDraggedId === id) return;
    event.preventDefault();
    const rect = event.currentTarget.getBoundingClientRect();
    const position: DropPosition = event.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
    setDropTarget({ id, position });
  }

  function moveNode(dragId: string, targetId: string, position: DropPosition) {
    commitNodes((current) => {
      if (dragId === targetId) return current;
      const movingNode = current.find((node) => node.id === dragId);
      if (!movingNode) return current;

      const withoutMovingNode = current.filter((node) => node.id !== dragId);
      const targetIndex = withoutMovingNode.findIndex((node) => node.id === targetId);
      if (targetIndex === -1) return current;

      const insertIndex = position === 'after' ? targetIndex + 1 : targetIndex;
      return [...withoutMovingNode.slice(0, insertIndex), movingNode, ...withoutMovingNode.slice(insertIndex)];
    });
  }

  function dropNode(event: ReactDragEvent<HTMLElement>, id: string) {
    event.preventDefault();
    const dragId = event.dataTransfer.getData('text/plain') || draggedIdRef.current || draggedId;
    const rect = event.currentTarget.getBoundingClientRect();
    const position: DropPosition = event.clientY < rect.top + rect.height / 2 ? 'before' : 'after';

    if (dragId && dragId !== id) {
      moveNode(dragId, id, position);
      setActiveNodeId(dragId);
    }

    draggedIdRef.current = null;
    setDraggedId(null);
    setDropTarget(null);
  }

  function endDrag() {
    draggedIdRef.current = null;
    setDraggedId(null);
    setDropTarget(null);
  }

  function renderDraggableNode(node: DocNode) {
    const isDropBefore = dropTarget?.id === node.id && dropTarget.position === 'before';
    const isDropAfter = dropTarget?.id === node.id && dropTarget.position === 'after';
    const isDragging = draggedId === node.id;
    const isActive = activeNodeId === node.id;

    return (
      <div
        key={node.id}
        onPointerDownCapture={() => setActiveNodeId(node.id)}
        onFocusCapture={() => setActiveNodeId(node.id)}
        onDragEnter={(event: ReactDragEvent<HTMLDivElement>) => updateDropTarget(event, node.id)}
        onDragOver={(event: ReactDragEvent<HTMLDivElement>) => updateDropTarget(event, node.id)}
        onDrop={(event: ReactDragEvent<HTMLDivElement>) => dropNode(event, node.id)}
        className={cx(
          'relative rounded-[1.75rem] transition',
          isDragging && 'opacity-45',
          isDropBefore && 'before:absolute before:-top-2 before:left-4 before:right-4 before:h-1 before:rounded-full before:bg-slate-950',
          isDropAfter && 'after:absolute after:-bottom-2 after:left-4 after:right-4 after:h-1 after:rounded-full after:bg-slate-950',
        )}
      >
        {node.kind === 'paragraph' ? (
          <ParagraphEditor
            node={node}
            isActive={isActive}
            dragHandle={<DragHandle onDragStart={(event) => startDrag(event, node.id)} onDragEnd={endDrag} />}
            onUpdate={updateParagraph}
            onDelete={deleteNode}
            onRememberCursor={rememberCursor}
            onRegisterRef={(id, element) => {
              paragraphRefs.current[id] = element;
            }}
          />
        ) : (
          <BlockEditor
            node={node}
            isActive={isActive}
            dragHandle={<DragHandle onDragStart={(event) => startDrag(event, node.id)} onDragEnd={endDrag} />}
            onUpdate={updateBlock}
            onDelete={deleteNode}
            onImageInput={handleImageInput}
            onRemoveImage={removeImage}
            onReorderImage={moveImage}
          />
        )}
      </div>
    );
  }

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-7xl flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8">
      <header className="rounded-[2rem] border border-white/70 bg-white/80 p-6 shadow-soft backdrop-blur">
        <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <button
            type="button"
            onClick={() => void handleBackToHome()}
            className="w-fit rounded-2xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            ← Documents
          </button>
          <SaveStatus state={saveState} error={saveError} lastSavedAt={lastSavedAt} />
        </div>

        <div className="grid gap-5 lg:grid-cols-[1fr_auto] lg:items-start">
          <div className="grid gap-3">
            <input
              value={title}
              onChange={(event) => setTitle(event.currentTarget.value)}
              placeholder="Untitled"
              lang="vi"
              className="w-full rounded-2xl border border-transparent bg-transparent px-0 py-1 text-3xl font-bold tracking-tight text-slate-950 outline-none transition placeholder:text-slate-400 focus:border-slate-200 focus:bg-white focus:px-4 sm:text-4xl"
              aria-label="Document title"
            />
            <textarea
              value={description}
              onChange={(event) => setDescription(event.currentTarget.value)}
              rows={textareaRows(description, 2)}
              spellCheck
              lang="vi"
              placeholder="Write a short document description here..."
              className="w-full rounded-2xl border border-slate-200 bg-white/70 px-4 py-3 text-base leading-7 text-slate-700 outline-none transition placeholder:text-slate-400 focus:border-slate-400 focus:bg-white"
              aria-label="Document description"
            />
          </div>
          <div className="text-center">
            <div className="rounded-2xl border border-slate-200 bg-white px-5 py-3">
              <p className="text-2xl font-bold text-slate-950">{stats.words}</p>
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Words</p>
            </div>
          </div>
        </div>
      </header>

      <section className="sticky top-3 z-20 rounded-[1.75rem] border border-white/70 bg-white/90 p-3 shadow-soft backdrop-blur">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto whitespace-nowrap pb-1">
            <span className="shrink-0 px-2 text-sm font-semibold text-slate-600">Insert:</span>
            <button
              type="button"
              onClick={() => insertNode('paragraph')}
              className={cx('shrink-0 rounded-2xl border px-3 py-2 text-sm font-semibold transition', PARAGRAPH_META.toolbarClass)}
            >
              + {PARAGRAPH_META.shortLabel}
            </button>
            {(Object.keys(BLOCKS) as BlockKind[]).map((kind) => (
              <button
                key={kind}
                type="button"
                onClick={() => insertNode(kind)}
                className={cx('shrink-0 rounded-2xl border px-3 py-2 text-sm font-semibold transition', BLOCKS[kind].toolbarClass)}
              >
                + {BLOCKS[kind].shortLabel}
              </button>
            ))}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={undoNodes}
              disabled={!undoStack.length}
              className="rounded-2xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45"
              title="Undo — Ctrl+Z"
            >
              Undo
            </button>
            <button
              type="button"
              onClick={redoNodes}
              disabled={!redoStack.length}
              className="rounded-2xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45"
              title="Redo — Ctrl+Y"
            >
              Redo
            </button>
            <button
              type="button"
              onClick={() => setViewMode((current) => (current === 'editor' ? 'preview' : 'editor'))}
              className="w-fit rounded-2xl border border-slate-900 bg-slate-950 px-4 py-2 text-sm font-semibold text-white transition hover:bg-slate-800"
            >
              {viewMode === 'editor' ? 'Preview lesson' : 'Back to editor'}
            </button>
          </div>
        </div>
      </section>

      {viewMode === 'editor' ? (
        <section className="w-full rounded-[2rem] border border-white/70 bg-white/85 p-4 shadow-soft backdrop-blur sm:p-6">
          <div className="mb-5">
            <h2 className="text-xl font-bold text-slate-950">Editor</h2>
            <p className="text-sm text-slate-500">Click any block to select where the next block should be appended. Use the handle on each block to drag it to a new position.</p>
          </div>

          {nodes.length > 0 ? (
            <div className="space-y-4">{nodes.map((node) => renderDraggableNode(node))}</div>
          ) : (
            <div className="rounded-[1.5rem] border border-dashed border-slate-300 bg-white p-8 text-center">
              <h3 className="text-lg font-bold text-slate-900">No blocks yet</h3>
              <p className="mx-auto mt-2 max-w-2xl text-sm leading-6 text-slate-500">
                Start by clicking <span className="font-semibold text-slate-700">+ Paragraph</span> in the toolbar, or add Animation, Interactive, Definition, Q/A, or Illustration blocks directly.
              </p>
            </div>
          )}
        </section>
      ) : (
        <LivePreview nodes={nodes} />
      )}
    </main>
  );
}

function SaveStatus({ state, error, lastSavedAt }: { state: SaveState; error: string; lastSavedAt: string }) {
  const label =
    state === 'saving'
      ? 'Saving...'
      : state === 'error'
        ? `Save failed${error ? `: ${error}` : ''}`
        : `Saved ${new Date(lastSavedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;

  return (
    <span
      className={cx(
        'inline-flex w-fit items-center rounded-full border px-3 py-1.5 text-xs font-bold',
        state === 'saving' && 'border-blue-200 bg-blue-50 text-blue-700',
        state === 'error' && 'border-red-200 bg-red-50 text-red-700',
        state === 'saved' && 'border-green-200 bg-green-50 text-green-700',
      )}
      title={error || undefined}
    >
      {label}
    </span>
  );
}

function DragHandle({ onDragStart, onDragEnd }: { onDragStart: (event: ReactDragEvent<HTMLElement>) => void; onDragEnd: () => void }) {
  return (
    <span
      role="button"
      tabIndex={0}
      draggable
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      title="Drag to reorder"
      className="inline-flex h-9 w-9 cursor-grab select-none items-center justify-center rounded-full border border-slate-200 bg-white/90 text-lg font-black leading-none text-slate-400 shadow-sm transition hover:border-slate-300 hover:text-slate-700 active:cursor-grabbing"
      aria-label="Drag block to reorder"
    >
      ⋮⋮
    </span>
  );
}

function ParagraphEditor({
  node,
  isActive,
  dragHandle,
  onUpdate,
  onDelete,
  onRememberCursor,
  onRegisterRef,
}: {
  node: ParagraphNode;
  isActive: boolean;
  dragHandle: ReactNode;
  onUpdate: (id: string, text: string) => void;
  onDelete: (id: string) => void;
  onRememberCursor: (id: string, element: HTMLTextAreaElement) => void;
  onRegisterRef: (id: string, element: HTMLTextAreaElement | null) => void;
}) {
  return (
    <article
      className={cx('rounded-3xl border p-4 shadow-sm transition', PARAGRAPH_META.cardClass)}
      style={isActive ? { borderColor: '#475569' } : undefined}
    >
      <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          {dragHandle}
          <span className={cx('inline-flex w-fit rounded-full px-3 py-1 text-sm font-bold', PARAGRAPH_META.badgeClass)}>{PARAGRAPH_META.label}</span>
        </div>
        <button
          type="button"
          onClick={() => onDelete(node.id)}
          className="w-fit rounded-full border border-red-200 bg-white/80 px-3 py-1.5 text-sm font-semibold text-red-700 transition hover:bg-red-50"
        >
          Delete paragraph
        </button>
      </div>
      <textarea
        ref={(element: HTMLTextAreaElement | null) => onRegisterRef(node.id, element)}
        value={node.text}
        rows={textareaRows(node.text, 5)}
        spellCheck
        lang="vi"
        onFocus={(event: { currentTarget: HTMLTextAreaElement }) => onRememberCursor(node.id, event.currentTarget)}
        onClick={(event: { currentTarget: HTMLTextAreaElement }) => onRememberCursor(node.id, event.currentTarget)}
        onKeyUp={(event: { currentTarget: HTMLTextAreaElement }) => onRememberCursor(node.id, event.currentTarget)}
        onSelect={(event: { currentTarget: HTMLTextAreaElement }) => onRememberCursor(node.id, event.currentTarget)}
        onChange={(event: { currentTarget: HTMLTextAreaElement }) => {
          onUpdate(node.id, event.currentTarget.value);
          onRememberCursor(node.id, event.currentTarget);
        }}
        placeholder="Write Vietnamese content, regular text, and LaTeX formulas here... Example: Đồ thị $y = ax^2 + bx + c$."
        className="min-h-36 w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-base leading-8 text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-slate-400 focus:bg-white"
      />
    </article>
  );
}

function BlockEditor({
  node,
  isActive,
  dragHandle,
  onUpdate,
  onDelete,
  onImageInput,
  onRemoveImage,
  onReorderImage,
}: {
  node: BlockNode;
  isActive: boolean;
  dragHandle: ReactNode;
  onUpdate: (id: string, patch: Partial<BlockNode>) => void;
  onDelete: (id: string) => void;
  onImageInput: (id: string, slot: ImageSlot, event: ChangeEvent<HTMLInputElement>) => void;
  onRemoveImage: (blockId: string, slot: ImageSlot, imageId: string) => void;
  onReorderImage: (blockId: string, slot: ImageSlot, dragImageId: string, targetImageId: string, position: DropPosition) => void;
}) {
  const meta = BLOCKS[node.blockKind];

  return (
    <article
      className={cx('rounded-3xl border p-4 shadow-sm transition', meta.cardClass)}
      style={isActive ? { borderColor: '#475569' } : undefined}
    >
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          {dragHandle}
          <span className={cx('inline-flex w-fit rounded-full px-3 py-1 text-sm font-bold', meta.badgeClass)}>{meta.label}</span>
        </div>
        <button
          type="button"
          onClick={() => onDelete(node.id)}
          className="w-fit rounded-full border border-red-200 bg-white/80 px-3 py-1.5 text-sm font-semibold text-red-700 transition hover:bg-red-50"
        >
          Delete block
        </button>
      </div>

      {node.blockKind === 'qa' ? (
        <div className="grid gap-4">
          <LabeledTextarea
            label="Question"
            value={node.question}
            placeholder="Type the learner question. Example: Tại sao nghiệm của phương trình bậc hai phụ thuộc vào $\Delta$?"
            onChange={(value) => onUpdate(node.id, { question: value })}
          />
          <ImagePicker
            label="Attach question image"
            images={node.questionImages}
            onInput={(event) => onImageInput(node.id, 'questionImages', event)}
            onRemove={(imageId) => onRemoveImage(node.id, 'questionImages', imageId)}
            onReorder={(dragImageId, targetImageId, position) => onReorderImage(node.id, 'questionImages', dragImageId, targetImageId, position)}
          />
          <LabeledTextarea
            label="Answer"
            value={node.answer}
            placeholder="Type the answer or explanation. You can include LaTeX such as $\Delta = b^2 - 4ac$."
            onChange={(value) => onUpdate(node.id, { answer: value })}
          />
          <ImagePicker
            label="Attach answer image"
            images={node.answerImages}
            onInput={(event) => onImageInput(node.id, 'answerImages', event)}
            onRemove={(imageId) => onRemoveImage(node.id, 'answerImages', imageId)}
            onReorder={(dragImageId, targetImageId, position) => onReorderImage(node.id, 'answerImages', dragImageId, targetImageId, position)}
          />
        </div>
      ) : (
        <div className="grid gap-4">
          <LabeledTextarea
            label="Block prompt / content"
            value={node.description}
            placeholder={meta.placeholder}
            onChange={(value) => onUpdate(node.id, { description: value })}
          />
          <ImagePicker
            label="Attach image"
            images={node.images}
            onInput={(event) => onImageInput(node.id, 'images', event)}
            onRemove={(imageId) => onRemoveImage(node.id, 'images', imageId)}
            onReorder={(dragImageId, targetImageId, position) => onReorderImage(node.id, 'images', dragImageId, targetImageId, position)}
          />
        </div>
      )}
    </article>
  );
}

function LabeledTextarea({ label, value, placeholder, onChange }: { label: string; value: string; placeholder: string; onChange: (value: string) => void }) {
  return (
    <label className="block">
      <span className="mb-2 block text-sm font-bold text-slate-700">{label}</span>
      <textarea
        value={value}
        rows={textareaRows(value, 3)}
        spellCheck
        lang="vi"
        onChange={(event: { currentTarget: HTMLTextAreaElement }) => onChange(event.currentTarget.value)}
        placeholder={placeholder}
        className="w-full rounded-2xl border border-white/80 bg-white/80 px-4 py-3 text-base leading-7 text-slate-900 outline-none ring-0 transition placeholder:text-slate-400 focus:border-slate-400 focus:bg-white"
      />
    </label>
  );
}

function ImagePicker({
  label,
  images,
  onInput,
  onRemove,
  onReorder,
}: {
  label: string;
  images: ImageItem[];
  onInput: (event: ChangeEvent<HTMLInputElement>) => void;
  onRemove: (imageId: string) => void;
  onReorder: (dragImageId: string, targetImageId: string, position: DropPosition) => void;
}) {
  const [draggedImageId, setDraggedImageId] = useState<string | null>(null);
  const [imageDropTarget, setImageDropTarget] = useState<{ id: string; position: DropPosition } | null>(null);
  const [selectedImageIndex, setSelectedImageIndex] = useState<number | null>(null);
  const imageDragStartedRef = useRef(false);
  const lastImageDragAtRef = useRef(0);

  useEffect(() => {
    if (selectedImageIndex !== null && selectedImageIndex >= images.length) {
      setSelectedImageIndex(images.length ? images.length - 1 : null);
    }
  }, [images.length, selectedImageIndex]);

  function getImageDropPosition(event: ReactDragEvent<HTMLElement>): DropPosition {
    const rect = event.currentTarget.getBoundingClientRect();
    return event.clientX < rect.left + rect.width / 2 ? 'before' : 'after';
  }

  function handleImageDragStart(event: ReactDragEvent<HTMLElement>, imageId: string) {
    event.stopPropagation();
    imageDragStartedRef.current = true;
    setDraggedImageId(imageId);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('application/x-gaionedu-image-id', imageId);
  }

  function handleImageDragOver(event: ReactDragEvent<HTMLElement>, targetImageId: string) {
    const dragImageId = event.dataTransfer.getData('application/x-gaionedu-image-id') || draggedImageId;
    if (!dragImageId || dragImageId === targetImageId) return;

    event.preventDefault();
    event.stopPropagation();
    setImageDropTarget({ id: targetImageId, position: getImageDropPosition(event) });
  }

  function handleImageDrop(event: ReactDragEvent<HTMLElement>, targetImageId: string) {
    event.preventDefault();
    event.stopPropagation();

    const dragImageId = event.dataTransfer.getData('application/x-gaionedu-image-id') || draggedImageId;
    if (!dragImageId || dragImageId === targetImageId) {
      setDraggedImageId(null);
      setImageDropTarget(null);
      return;
    }

    onReorder(dragImageId, targetImageId, getImageDropPosition(event));
    setDraggedImageId(null);
    setImageDropTarget(null);
  }

  function handleImageDragEnd() {
    setDraggedImageId(null);
    setImageDropTarget(null);
    lastImageDragAtRef.current = Date.now();
    window.setTimeout(() => {
      imageDragStartedRef.current = false;
    }, 200);
  }

  function openImagePreview(index: number) {
    if (imageDragStartedRef.current || Date.now() - lastImageDragAtRef.current < 250) return;
    setSelectedImageIndex(index);
  }

  return (
    <div>
      <label className="inline-flex cursor-pointer items-center rounded-2xl border border-slate-200 bg-white/90 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-white">
        {label}
        <input type="file" accept="image/*" multiple className="sr-only" onChange={onInput} />
      </label>
      {images.length > 0 ? (
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
          {images.map((image, index) => {
            const isImageDragging = draggedImageId === image.id;
            const isDropBefore = imageDropTarget?.id === image.id && imageDropTarget.position === 'before';
            const isDropAfter = imageDropTarget?.id === image.id && imageDropTarget.position === 'after';

            return (
              <figure
                key={image.id}
                draggable
                onDragStart={(event) => handleImageDragStart(event, image.id)}
                onDragEnter={(event) => handleImageDragOver(event, image.id)}
                onDragOver={(event) => handleImageDragOver(event, image.id)}
                onDrop={(event) => handleImageDrop(event, image.id)}
                onDragEnd={handleImageDragEnd}
                onClick={() => openImagePreview(index)}
                className={cx(
                  'relative cursor-grab overflow-hidden rounded-2xl border border-white bg-white shadow-sm transition hover:border-slate-300 active:cursor-grabbing',
                  isImageDragging && 'opacity-45',
                  isDropBefore && 'before:absolute before:bottom-2 before:left-1 before:top-2 before:z-10 before:w-1 before:rounded-full before:bg-slate-950',
                  isDropAfter && 'after:absolute after:bottom-2 after:right-1 after:top-2 after:z-10 after:w-1 after:rounded-full after:bg-slate-950',
                )}
                title="Click to preview. Drag image to reorder."
              >
                <div className="flex h-32 items-center justify-center bg-slate-50 p-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={imageSource(image)} alt={image.name} draggable={false} className="max-h-full max-w-full object-contain" />
                </div>
                <figcaption className="truncate px-2 py-1 text-xs text-slate-500">{image.name}</figcaption>
                <button
                  type="button"
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={(event) => {
                    event.stopPropagation();
                    onRemove(image.id);
                  }}
                  className="absolute right-2 top-2 rounded-full bg-white/90 px-2 py-1 text-xs font-bold text-red-600 shadow-sm hover:bg-red-50"
                >
                  Remove
                </button>
              </figure>
            );
          })}
        </div>
      ) : null}
      <ImageLightbox
        images={images}
        activeIndex={selectedImageIndex}
        onClose={() => setSelectedImageIndex(null)}
        onPrevious={() => setSelectedImageIndex((current) => (current === null ? null : (current - 1 + images.length) % images.length))}
        onNext={() => setSelectedImageIndex((current) => (current === null ? null : (current + 1) % images.length))}
      />
    </div>
  );
}

function ImageLightbox({
  images,
  activeIndex,
  onClose,
  onPrevious,
  onNext,
}: {
  images: ImageItem[];
  activeIndex: number | null;
  onClose: () => void;
  onPrevious: () => void;
  onNext: () => void;
}) {
  const [isMounted, setIsMounted] = useState(false);
  const activeImage = activeIndex === null ? null : images[activeIndex];

  useEffect(() => {
    setIsMounted(true);
  }, []);

  useEffect(() => {
    if (!activeImage) return;

    const originalBodyOverflow = document.body.style.overflow;
    const originalBodyPaddingRight = document.body.style.paddingRight;
    const originalHtmlOverflow = document.documentElement.style.overflow;
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;

    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    if (scrollbarWidth > 0) {
      document.body.style.paddingRight = `${scrollbarWidth}px`;
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose();
      if (event.key === 'ArrowLeft') onPrevious();
      if (event.key === 'ArrowRight') onNext();
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = originalBodyOverflow;
      document.body.style.paddingRight = originalBodyPaddingRight;
      document.documentElement.style.overflow = originalHtmlOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [activeImage, onClose, onNext, onPrevious]);

  if (!activeImage || activeIndex === null || !isMounted) return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Image preview"
      className="fixed inset-0 z-[9999] flex h-screen w-screen items-center justify-center overflow-hidden bg-black/80 text-white backdrop-blur-[2px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <button
        type="button"
        onMouseDown={(event) => event.stopPropagation()}
        onClick={onClose}
        className="absolute right-5 top-5 z-20 rounded-full bg-white/10 px-4 py-2 text-sm font-bold text-white backdrop-blur transition hover:bg-white/20"
      >
        Close
      </button>

      <div className="absolute left-5 top-5 z-20 max-w-[calc(100vw-10rem)] text-white/80" onMouseDown={(event) => event.stopPropagation()}>
        <p className="truncate text-sm font-bold text-white">{activeImage.name}</p>
        <p className="text-xs text-white/60">Image preview</p>
      </div>

      {images.length > 1 ? (
        <button
          type="button"
          onMouseDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation();
            onPrevious();
          }}
          className="absolute left-5 top-1/2 z-20 -translate-y-1/2 rounded-full bg-white/10 px-4 py-3 text-sm font-bold text-white backdrop-blur transition hover:bg-white/20"
          aria-label="View previous image"
        >
          Prev
        </button>
      ) : null}

      <div className="flex h-full w-full items-center justify-center p-6 pb-20 pt-16" onMouseDown={(event) => event.stopPropagation()}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={imageSource(activeImage)} alt={activeImage.name} className="max-h-full max-w-full select-none object-contain" />
      </div>

      {images.length > 1 ? (
        <button
          type="button"
          onMouseDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation();
            onNext();
          }}
          className="absolute right-5 top-1/2 z-20 -translate-y-1/2 rounded-full bg-white/10 px-4 py-3 text-sm font-bold text-white backdrop-blur transition hover:bg-white/20"
          aria-label="View next image"
        >
          Next
        </button>
      ) : null}

      <div className="absolute bottom-6 left-1/2 z-20 -translate-x-1/2 rounded-full bg-white/10 px-4 py-2 text-sm font-bold text-white backdrop-blur" aria-live="polite" onMouseDown={(event) => event.stopPropagation()}>
        {activeIndex + 1} / {images.length}
      </div>
    </div>,
    document.body,
  );
}

function LivePreview({ nodes }: { nodes: DocNode[] }) {
  return (
    <section className="w-full rounded-[2rem] border border-white/70 bg-white/85 p-4 shadow-soft backdrop-blur sm:p-6">
      <div className="space-y-5 rounded-[1.5rem] border border-slate-200 bg-white p-5">
        {nodes.length > 0 ? (
          nodes.map((node) =>
            node.kind === 'paragraph' ? (
              <section key={node.id} className="prose prose-slate max-w-none border-b border-slate-100 pb-4 last:border-b-0 last:pb-0">
                <LatexText text={node.text} />
              </section>
            ) : (
              <PreviewBlock key={node.id} node={node} />
            ),
          )
        ) : (
          <div className="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">No blocks to preview yet.</div>
        )}
      </div>
    </section>
  );
}

function PreviewBlock({ node }: { node: BlockNode }) {
  const meta = BLOCKS[node.blockKind];

  return (
    <section className={cx('rounded-3xl border p-4', meta.cardClass)}>
      <span className={cx('mb-3 inline-flex rounded-full px-3 py-1 text-sm font-bold', meta.badgeClass)}>{meta.label}</span>
      {node.blockKind === 'qa' ? (
        <div className="grid gap-4">
          <div className="rounded-2xl bg-white/75 p-3">
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-red-700">Question</p>
            <LatexText text={node.question} />
            <PreviewImages images={node.questionImages} />
          </div>
          <div className="rounded-2xl bg-white/75 p-3">
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-red-700">Answer</p>
            <LatexText text={node.answer} />
            <PreviewImages images={node.answerImages} />
          </div>
        </div>
      ) : (
        <div className="rounded-2xl bg-white/75 p-3">
          <LatexText text={node.description} />
          <PreviewImages images={node.images} />
        </div>
      )}
    </section>
  );
}

function PreviewImages({ images }: { images: ImageItem[] }) {
  const [selectedImageIndex, setSelectedImageIndex] = useState<number | null>(null);

  if (!images.length) return null;

  return (
    <div className="mt-4 grid grid-cols-2 gap-3">
      {images.map((image, index) => (
        <figure
          key={image.id}
          role="button"
          tabIndex={0}
          onClick={() => setSelectedImageIndex(index)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              setSelectedImageIndex(index);
            }
          }}
          className="cursor-pointer overflow-hidden rounded-2xl border border-slate-200 bg-white transition hover:border-slate-400"
          title="Click to view full image"
        >
          <div className="flex h-36 items-center justify-center bg-slate-50 p-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={imageSource(image)} alt={image.name} className="max-h-full max-w-full object-contain" />
          </div>
          <figcaption className="truncate px-3 py-2 text-xs text-slate-500">{image.name}</figcaption>
        </figure>
      ))}
      <ImageLightbox
        images={images}
        activeIndex={selectedImageIndex}
        onClose={() => setSelectedImageIndex(null)}
        onPrevious={() => setSelectedImageIndex((current) => (current === null ? null : (current - 1 + images.length) % images.length))}
        onNext={() => setSelectedImageIndex((current) => (current === null ? null : (current + 1) % images.length))}
      />
    </div>
  );
}

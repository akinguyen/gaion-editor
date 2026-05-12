'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import CreatorEditor from '@/components/CreatorEditor';
import { ContentDocument, ContentDocumentRow, normalizeDocument } from '@/lib/contentTypes';
import { isSupabaseConfigured, supabase } from '@/lib/supabaseClient';

type LoadState = 'idle' | 'loading' | 'ready' | 'error';

function formatDate(value: string) {
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(value));
  } catch {
    return value;
  }
}

function countWords(document: ContentDocument) {
  return document.nodes
    .filter((node) => node.kind === 'paragraph')
    .flatMap((node) => node.text.trim().split(/\s+/).filter(Boolean)).length;
}

export default function HomePage() {
  const [documents, setDocuments] = useState<ContentDocument[]>([]);
  const [activeDocument, setActiveDocument] = useState<ContentDocument | null>(null);
  const [loadState, setLoadState] = useState<LoadState>('idle');
  const [errorMessage, setErrorMessage] = useState('');
  const [isCreating, setIsCreating] = useState(false);

  const sortedDocuments = useMemo(
    () => [...documents].sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()),
    [documents],
  );

  const loadDocuments = useCallback(async () => {
    if (!supabase) return;

    setLoadState('loading');
    setErrorMessage('');

    const { data, error } = await supabase
      .from('content_documents')
      .select('id,title,description,content,created_at,updated_at')
      .order('updated_at', { ascending: false });

    if (error) {
      setLoadState('error');
      setErrorMessage(error.message);
      return;
    }

    setDocuments(((data ?? []) as ContentDocumentRow[]).map(normalizeDocument));
    setLoadState('ready');
  }, []);

  useEffect(() => {
    if (isSupabaseConfigured) {
      void loadDocuments();
    }
  }, [loadDocuments]);

  async function createDocument() {
    if (!supabase || isCreating) return;

    setIsCreating(true);
    setErrorMessage('');

    const { data, error } = await supabase
      .from('content_documents')
      .insert({ title: 'Untitled', description: '', content: [] })
      .select('id,title,description,content,created_at,updated_at')
      .single();

    setIsCreating(false);

    if (error) {
      setErrorMessage(error.message);
      setLoadState('error');
      return;
    }

    const newDocument = normalizeDocument(data as ContentDocumentRow);
    setDocuments((current) => [newDocument, ...current]);
    setActiveDocument(newDocument);
  }

  function handleDocumentSaved(updatedDocument: ContentDocument) {
    setActiveDocument(updatedDocument);
    setDocuments((current) => {
      const exists = current.some((document) => document.id === updatedDocument.id);
      const next = exists
        ? current.map((document) => (document.id === updatedDocument.id ? updatedDocument : document))
        : [updatedDocument, ...current];
      return next.sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime());
    });
  }

  if (!isSupabaseConfigured) {
    return (
      <main className="mx-auto flex min-h-screen w-full max-w-5xl items-center px-4 py-10 sm:px-6 lg:px-8">
        <section className="w-full rounded-[2rem] border border-white/70 bg-white/90 p-6 shadow-soft backdrop-blur sm:p-8">
          <p className="text-sm font-bold uppercase tracking-[0.25em] text-slate-400">Setup needed</p>
          <h1 className="mt-3 text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl">Connect Supabase first</h1>
          <p className="mt-4 max-w-3xl text-base leading-7 text-slate-600">
            Create a Supabase project, run <code className="rounded bg-slate-100 px-1.5 py-0.5">supabase/schema.sql</code>, then copy{' '}
            <code className="rounded bg-slate-100 px-1.5 py-0.5">.env.example</code> to{' '}
            <code className="rounded bg-slate-100 px-1.5 py-0.5">.env.local</code> and add your project URL and anon key.
          </p>
        </section>
      </main>
    );
  }

  if (activeDocument) {
    return (
      <CreatorEditor
        document={activeDocument}
        onBack={() => {
          setActiveDocument(null);
          void loadDocuments();
        }}
        onDocumentSaved={handleDocumentSaved}
      />
    );
  }

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-7xl flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8">
      <header className="rounded-[2rem] border border-white/70 bg-white/85 p-6 shadow-soft backdrop-blur sm:p-8">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-bold uppercase tracking-[0.25em] text-slate-400">GaionEdu documents</p>
            <h1 className="mt-2 text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl">Content documents</h1>
            <p className="mt-3 max-w-2xl text-base leading-7 text-slate-600">
              Create a new lesson document, or reopen an existing one. Edits are auto-saved to Supabase while you work.
            </p>
          </div>
          <button
            type="button"
            onClick={createDocument}
            disabled={isCreating}
            className="inline-flex w-fit items-center justify-center rounded-2xl border border-slate-900 bg-slate-950 px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isCreating ? 'Creating...' : '+ New document'}
          </button>
        </div>
      </header>

      {errorMessage ? (
        <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">{errorMessage}</div>
      ) : null}

      <section className="rounded-[2rem] border border-white/70 bg-white/80 p-4 shadow-soft backdrop-blur sm:p-6">
        {loadState === 'loading' ? (
          <div className="rounded-[1.5rem] border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">Loading documents...</div>
        ) : sortedDocuments.length > 0 ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {sortedDocuments.map((document) => (
              <button
                key={document.id}
                type="button"
                onClick={() => setActiveDocument(document)}
                className="group rounded-[1.5rem] border border-slate-200 bg-white p-5 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-md"
              >
                <div className="flex items-start justify-between gap-3">
                  <h2 className="line-clamp-2 text-xl font-bold text-slate-950 group-hover:text-slate-700">{document.title || 'Untitled'}</h2>
                  <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-500">Edit</span>
                </div>
                <p className="mt-3 line-clamp-3 min-h-[4.5rem] text-sm leading-6 text-slate-500">
                  {document.description || 'No description yet.'}
                </p>
                <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-4 text-xs font-semibold text-slate-500">
                  <span>{countWords(document)} words</span>
                  <span>{document.nodes.length} blocks</span>
                </div>
                <p className="mt-2 text-xs text-slate-400">Updated {formatDate(document.updated_at)}</p>
              </button>
            ))}
          </div>
        ) : (
          <div className="rounded-[1.5rem] border border-dashed border-slate-300 bg-white p-8 text-center">
            <h2 className="text-xl font-bold text-slate-950">No documents yet</h2>
            <p className="mx-auto mt-2 max-w-2xl text-sm leading-6 text-slate-500">Click New document to create your first empty content document.</p>
          </div>
        )}
      </section>
    </main>
  );
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Markdown from 'react-native-markdown-display';
import { PressableFeedback as Pressable } from '@/components/ui/PressableFeedback';
import { flushPendingNoteSaves, genNoteId, loadNotes, removeNote, upsertNote, upsertNoteDebounced, type Note } from '@/lib/db/notesStorage';
import { Skeleton } from '@/components/ui/Skeleton';
import { LinkPreview, extractUrls } from '@/components/ui/LinkPreview';
import { useTheme } from '@/lib/theme/ThemeContext';
import type { ThemeColors } from '@/lib/theme/tokens';
import { typography } from '@/lib/theme/typography';
import { cardShadow } from '@/lib/theme/shadow';

import { radius, spacing } from '@/lib/theme/tokens';
// ── Helpers ────────────────────────────────────────────────────────────────────
function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function getBacklinks(notes: Note[], target: Note): Note[] {
  return notes.filter(n => n.id !== target.id && n.content.includes(`[[${target.title}]]`));
}

function extractWikilinks(content: string): string[] {
  const titles = new Set<string>();
  for (const match of content.matchAll(/\[\[([^\]]+)\]\]/g)) {
    const title = match[1].trim();
    if (title) titles.add(title);
  }
  return Array.from(titles);
}

// ── Component ──────────────────────────────────────────────────────────────────
type Screen = 'list' | 'edit';

export default function NotesScreen() {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [notes, setNotes] = useState<Note[]>([]);
  const [screen, setScreen] = useState<Screen>('list');
  const [activeNote, setActiveNote] = useState<Note | null>(null);
  const [search, setSearch] = useState('');
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editContent, setEditContent] = useState('');
  const [editTags, setEditTags] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [forcedSelection, setForcedSelection] = useState<{ start: number; end: number } | undefined>(undefined);
  const [previewMode, setPreviewMode] = useState(false);
  const contentCursorRef = useRef<{ start: number; end: number }>({ start: 0, end: 0 });

  // A failed load must never look identical to "you genuinely have zero notes" - that reads as
  // data loss. Errors get their own state and their own screen, distinct from the empty state.
  const fetchNotes = useCallback(async () => {
    try {
      setNotes(await loadNotes());
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load notes.');
    }
  }, []);

  useEffect(() => {
    (async () => {
      await fetchNotes();
      setLoaded(true);
    })();
    // Safety net: a debounced keystroke save still pending when this screen unmounts (app
    // backgrounded mid-edit, tab switched without hitting the explicit flush in back()) would
    // otherwise be silently dropped.
    return () => { void flushPendingNoteSaves(); };
  }, [fetchNotes]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await fetchNotes();
    } finally {
      setRefreshing(false);
    }
  }, [fetchNotes]);

  // Both scan every note's content - cheap at a handful of notes, but scale with total note
  // count, and backlinks/wikilinks recompute on every keystroke via persistNote/setEditContent,
  // so they're memoized rather than left to rerun on renders that don't actually change them.
  const backlinks = useMemo(
    () => (activeNote ? getBacklinks(notes, activeNote) : []),
    [notes, activeNote]
  );
  const wikilinks = useMemo(() => extractWikilinks(editContent), [editContent]);
  // Extract URLs from content for link previews
  const contentUrls = useMemo(() => extractUrls(editContent), [editContent]);

  function openNote(note: Note) {
    // Flush before switching notes (e.g. via a backlink) so an in-progress debounced edit on the
    // note being left isn't lost.
    void flushPendingNoteSaves();
    setPreviewMode(false);
    setActiveNote(note);
    setEditTitle(note.title);
    setEditContent(note.content);
    setEditTags(note.tags.join(', '));
    setScreen('edit');
  }

  function newNote() {
    const note: Note = {
      id: genNoteId(),
      title: 'Untitled',
      content: '',
      tags: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    setNotes(prev => [note, ...prev]);
    void upsertNote(note);
    openNote(note);
  }

  // Saves on every keystroke rather than on blur — onBlur never fires reliably for every way a
  // user can leave a field (tapping the drawer's hamburger icon, switching tabs, etc.), which was
  // silently dropping edits with zero feedback that anything had gone wrong. Debounced so typing
  // fires one network write per pause instead of one per keystroke - flushPendingNoteSaves()
  // covers the case where the user navigates away mid-pause.
  function persistNote(fields: Partial<Pick<Note, 'title' | 'content' | 'tags'>>) {
    if (!activeNote) return;
    const updated: Note = { ...activeNote, ...fields, updatedAt: new Date().toISOString() };
    setActiveNote(updated);
    setNotes(prev => prev.map(n => (n.id === updated.id ? updated : n)));
    upsertNoteDebounced(updated);
  }

  function updateTitle(value: string) {
    setEditTitle(value);
    persistNote({ title: value });
  }

  function updateTags(value: string) {
    setEditTags(value);
    persistNote({ tags: value.split(',').map(t => t.trim()).filter(Boolean) });
  }

  function updateContent(value: string) {
    setEditContent(value);
    persistNote({ content: value });
  }

  // Roam/Obsidian-style bracket pairing: typing "[" auto-inserts the matching "]" with the
  // cursor left between them, and typing "]" right before one already there skips over it
  // instead of duplicating. The insertion point comes from the tracked cursor position
  // (contentCursorRef), not from diffing prev/value — a run of identical "]" characters makes
  // diffing ambiguous (inserting mid-run is textually indistinguishable from appending at the
  // end), so only the real, known cursor position can tell them apart.
  function handleContentChange(value: string) {
    const prev = editContent;
    const cursor = contentCursorRef.current.start;
    const isSingleInsert = value.length === prev.length + 1 && cursor >= 0 && cursor <= prev.length;

    if (isSingleInsert) {
      const inserted = value[cursor];
      if (inserted === '[') {
        const next = `${value.slice(0, cursor + 1)}]${value.slice(cursor + 1)}`;
        contentCursorRef.current = { start: cursor + 1, end: cursor + 1 };
        setForcedSelection(contentCursorRef.current);
        updateContent(next);
        return;
      }
      if (inserted === ']' && prev[cursor] === ']') {
        contentCursorRef.current = { start: cursor + 1, end: cursor + 1 };
        setForcedSelection(contentCursorRef.current);
        return; // leave content as-is; the controlled `value` prop reverts the native duplicate
      }
      if (inserted === '\n' && continueList(value, prev, cursor)) return;
      contentCursorRef.current = { start: cursor + 1, end: cursor + 1 };
      updateContent(value);
      return;
    }

    contentCursorRef.current = { start: value.length, end: value.length };
    updateContent(value);
  }

  // Word/Notes-style list continuation: pressing Enter on a numbered ("1. ") or bulleted ("- "/"* ")
  // line carries the marker to the next line, incrementing numbers as it goes. Pressing Enter on
  // an empty list item (just the marker, no text) exits the list instead of piling up another
  // blank one - matches how iOS Notes and Word both behave.
  function continueList(value: string, prev: string, cursor: number): boolean {
    const lineStart = prev.lastIndexOf('\n', cursor - 1) + 1;
    const currentLine = prev.slice(lineStart, cursor);

    const numbered = currentLine.match(/^(\s*)(\d+)([.)])\s(.*)$/);
    const bulleted = !numbered ? currentLine.match(/^(\s*)([-*])\s(.*)$/) : null;

    let rest: string;
    let nextMarker: string;
    if (numbered) {
      rest = numbered[4];
      nextMarker = `${numbered[1]}${Number(numbered[2]) + 1}${numbered[3]} `;
    } else if (bulleted) {
      rest = bulleted[3];
      nextMarker = `${bulleted[1]}${bulleted[2]} `;
    } else {
      return false;
    }

    if (!rest.trim()) {
      // Empty item - clear the marker line rather than continuing the list.
      const next = `${value.slice(0, lineStart)}${value.slice(cursor + 1)}`;
      contentCursorRef.current = { start: lineStart, end: lineStart };
      setForcedSelection(contentCursorRef.current);
      updateContent(next);
      return true;
    }

    const next = `${value.slice(0, cursor + 1)}${nextMarker}${value.slice(cursor + 1)}`;
    const nextCursor = cursor + 1 + nextMarker.length;
    contentCursorRef.current = { start: nextCursor, end: nextCursor };
    setForcedSelection(contentCursorRef.current);
    updateContent(next);
    return true;
  }

  function handleContentSelectionChange(e: { nativeEvent: { selection: { start: number; end: number } } }) {
    contentCursorRef.current = e.nativeEvent.selection;
    if (forcedSelection) setForcedSelection(undefined);
  }

  function openOrCreateLinkedNote(title: string) {
    const existing = notes.find(n => n.title.toLowerCase() === title.toLowerCase());
    if (existing) { openNote(existing); return; }
    const note: Note = {
      id: genNoteId(),
      title,
      content: '',
      tags: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    setNotes(prev => [note, ...prev]);
    void upsertNote(note);
    openNote(note);
  }

  function deleteNote() {
    if (!activeNote) return;
    const id = activeNote.id;
    Alert.alert('Delete note', `"${activeNote.title}" will be permanently deleted.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete', style: 'destructive', onPress: () => {
          setNotes(prev => prev.filter(n => n.id !== id));
          void removeNote(id);
          setScreen('list'); setActiveNote(null);
        },
      },
    ]);
  }

  function back() {
    if (activeNote && !activeNote.title.trim()) persistNote({ title: 'Untitled' });
    void flushPendingNoteSaves();
    setScreen('list'); setActiveNote(null);
  }

  const filtered = useMemo(() => notes.filter(n =>
    (!search ||
      n.title.toLowerCase().includes(search.toLowerCase()) ||
      n.content.toLowerCase().includes(search.toLowerCase()) ||
      n.tags.some(t => t.toLowerCase().includes(search.toLowerCase()))) &&
    (!activeTag || n.tags.includes(activeTag))
  ), [notes, search, activeTag]);

  if (!loaded) return (
    <View style={styles.container}>
      <View style={styles.listHeader}>
        <View style={styles.hero}>
          <Text style={styles.eyebrow}>zettelkasten</Text>
          <Text style={styles.title}>Your notes</Text>
        </View>
      </View>
      <View style={styles.listScroll}>
        {[0, 1, 2].map((i) => (
          <View key={i} style={styles.noteCard}>
            <Skeleton style={{ height: 17, width: '60%' }} />
            <Skeleton style={{ height: 14, width: '90%' }} />
            <Skeleton style={{ height: 12, width: '30%' }} />
          </View>
        ))}
      </View>
    </View>
  );

  // ── Edit screen ──
  if (screen === 'edit' && activeNote) {
    return (
      <View style={styles.editContainer}>
        {/* Toolbar */}
        <View style={styles.toolbar}>
          <Pressable onPress={back} style={styles.backBtn}>
            <Text style={styles.backBtnText}>← Notes</Text>
          </Pressable>
          <Text style={styles.savedLabel} numberOfLines={1}>Saved automatically</Text>
          <Pressable onPress={() => setPreviewMode(v => !v)} style={styles.previewToggle}>
            <Text style={styles.previewToggleText}>{previewMode ? 'Edit' : 'Preview'}</Text>
          </Pressable>
          <Pressable onPress={deleteNote} style={styles.deleteButton}>
            <Text style={styles.deleteButtonText}>Delete</Text>
          </Pressable>
        </View>

        <ScrollView style={styles.fill} contentContainerStyle={styles.editScroll} keyboardShouldPersistTaps="handled">
          <TextInput
            style={styles.titleInput}
            value={editTitle}
            onChangeText={updateTitle}
            placeholder="Note title…"
            placeholderTextColor={colors.textMuted}
            multiline
          />
          <TextInput
            style={styles.tagsInput}
            value={editTags}
            onChangeText={updateTags}
            placeholder="Tags (comma separated)…"
            placeholderTextColor={colors.textMuted}
          />
          {previewMode ? (
            <View style={styles.previewBox}>
              {editContent.trim() ? (
                <Markdown style={markdownStyles(colors)}>{editContent}</Markdown>
              ) : (
                <Text style={styles.muted}>Nothing to preview yet.</Text>
              )}
            </View>
          ) : (
            <TextInput
              style={styles.contentInput}
              value={editContent}
              onChangeText={handleContentChange}
              selection={forcedSelection}
              onSelectionChange={handleContentSelectionChange}
              multiline
              textAlignVertical="top"
              placeholder={'Write in plain text or markdown…\n\nLink to other notes with [[Note Title]]\nPaste URLs for automatic link previews'}
              placeholderTextColor={colors.textMuted}
            />
          )}

          {/* Link previews for URLs in content */}
          {contentUrls.length > 0 && (
            <View style={styles.backlinkPanel}>
              <Text style={styles.backlinkTitle}>🔗 Link Previews</Text>
              {contentUrls.map((url, i) => (
                <LinkPreview key={`${url}-${i}`} url={url} />
              ))}
            </View>
          )}

          {/* Outgoing wikilinks */}
          {wikilinks.length > 0 && (
            <View style={styles.backlinkPanel}>
              <Text style={styles.backlinkTitle}>🔗 Links to</Text>
              {wikilinks.map(title => {
                const exists = notes.some(n => n.title.toLowerCase() === title.toLowerCase() && n.id !== activeNote.id);
                return (
                  <Pressable key={title} onPress={() => openOrCreateLinkedNote(title)}>
                    <Text style={styles.backlinkItem}>{exists ? '→' : '+ create'} {title}</Text>
                  </Pressable>
                );
              })}
            </View>
          )}

          {/* Backlinks */}
          {backlinks.length > 0 && (
            <View style={styles.backlinkPanel}>
              <Text style={styles.backlinkTitle}>🔗 Linked from</Text>
              {backlinks.map(n => (
                <Pressable key={n.id} onPress={() => openNote(n)}>
                  <Text style={styles.backlinkItem}>← {n.title}</Text>
                </Pressable>
              ))}
            </View>
          )}
        </ScrollView>
      </View>
    );
  }

  // ── List screen ──
  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.listHeader}>
        <View style={styles.hero}>
          <Text style={styles.eyebrow}>zettelkasten</Text>
          <Text style={styles.title}>Your notes</Text>
        </View>
        <Pressable style={styles.newBtn} onPress={newNote}>
          <Text style={styles.newBtnText}>+ New</Text>
        </Pressable>
      </View>

      <TextInput
        style={styles.searchInput}
        placeholder="Search notes, tags…"
        placeholderTextColor={colors.textMuted}
        value={search}
        onChangeText={setSearch}
      />

      {activeTag && (
        <Pressable style={styles.activeTagFilter} onPress={() => setActiveTag(null)}>
          <Text style={styles.activeTagFilterText}>Filtering by &ldquo;{activeTag}&rdquo; ✕</Text>
        </Pressable>
      )}

      <ScrollView
        style={styles.fill}
        contentContainerStyle={styles.listScroll}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} tintColor={colors.primary} colors={[colors.primary]} />}
      >
        {loadError ? (
          <View style={styles.emptyState}>
            <Text style={styles.emptyEmoji}>⚠️</Text>
            <Text style={styles.emptyTitle}>Couldn&apos;t load your notes</Text>
            <Text style={styles.muted}>{loadError}</Text>
            <Text style={styles.muted}>This doesn&apos;t mean they&apos;re gone — pull down to retry.</Text>
          </View>
        ) : filtered.length === 0 && (
          <View style={styles.emptyState}>
            <Text style={styles.emptyEmoji}>📝</Text>
            <Text style={styles.emptyTitle}>{search ? 'No notes match your search' : 'No notes yet'}</Text>
            <Text style={styles.muted}>Tap + New to create your first note. Link notes with {'[[Title]]'}</Text>
          </View>
        )}
        {filtered.map(note => (
          <Pressable key={note.id} style={styles.noteCard} onPress={() => openNote(note)}>
            <Text style={styles.noteTitle} numberOfLines={1}>{note.title}</Text>
            <Text style={styles.notePreview} numberOfLines={2}>{note.content || '(empty)'}</Text>
            {/* Link previews in list preview */}
            {extractUrls(note.content).length > 0 && (
              <View style={styles.linkPreviewList}>
                {extractUrls(note.content).map((url, i) => (
                  <LinkPreview key={`${note.id}-${url}-${i}`} url={url} style={styles.linkPreviewCompact} />
                ))}
              </View>
            )}
            <View style={styles.noteMeta}>
              <Text style={styles.noteDate}>{fmtDate(note.updatedAt)}</Text>
              {note.tags.length > 0 && (
                <View style={styles.tagRow}>
                  {note.tags.slice(0, 3).map(t => (
                    <Pressable key={t} style={styles.tag} onPress={(event) => { event.stopPropagation(); setActiveTag(t); }}>
                      <Text style={styles.tagText}>{t}</Text>
                    </Pressable>
                  ))}
                </View>
              )}
            </View>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container:         { flex: 1, backgroundColor: colors.background },
    fill:              { flex: 1 },
    listHeader:        { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', padding: spacing.xl, paddingBottom: spacing.md },
    hero:              { gap: spacing.xxs },
    eyebrow:           { color: colors.primary, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 1, fontSize: 12 },
    title:             { ...typography.display2, color: colors.text },
    newBtn:            { backgroundColor: colors.primary, borderRadius: radius.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
    newBtnText:        { color: colors.onPrimary, fontWeight: '600', fontSize: 14 },
    searchInput:       { marginHorizontal: spacing.xl, marginBottom: spacing.sm, backgroundColor: colors.surface, borderRadius: radius.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, color: colors.text, fontSize: 15, borderWidth: 1, borderColor: colors.border },
    activeTagFilter:   { alignSelf: 'flex-start', marginHorizontal: spacing.xl, marginBottom: spacing.sm, backgroundColor: colors.chipBackground, borderRadius: radius.pill, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
    activeTagFilterText: { color: colors.primary, fontWeight: '600', fontSize: 12 },
    listScroll:        { padding: spacing.xl, paddingTop: spacing.xs, gap: spacing.md, paddingBottom: 40 },
    noteCard:          { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.sm, ...cardShadow, borderWidth: 1, borderColor: colors.border },
    noteTitle:         { fontSize: 17, fontWeight: '600', color: colors.text },
    notePreview:       { fontSize: 14, color: colors.textMuted, lineHeight: 20 },
    linkPreviewList:   { marginTop: spacing.sm, gap: spacing.sm },
    linkPreviewCompact: { marginBottom: spacing.xs },
    noteMeta:          { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm },
    noteDate:          { fontSize: 12, color: colors.textMuted },
    tagRow:            { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' },
    tag:               { backgroundColor: colors.surfaceAlt, borderRadius: radius.sm, paddingHorizontal: spacing.sm, paddingVertical: spacing.xxs },
    tagText:           { fontSize: 11, color: colors.primary, fontWeight: '600' },
    emptyState:        { alignItems: 'center', padding: 40, gap: spacing.md },
    emptyEmoji:        { fontSize: 48 },
    emptyTitle:        { fontSize: 18, fontWeight: '600', color: colors.text },
    muted:             { color: colors.textMuted, fontSize: 13, textAlign: 'center' },
    // Edit screen
    editContainer:     { flex: 1, backgroundColor: colors.background },
    toolbar:           { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: colors.surface, gap: spacing.md },
    backBtn:           { paddingVertical: spacing.xs, paddingHorizontal: spacing.xxs },
    backBtnText:       { color: colors.primary, fontWeight: '600', fontSize: 15 },
    savedLabel:        { flex: 1, fontSize: 12, color: colors.textMuted, textAlign: 'center', fontWeight: '600' },
    previewToggle:      { paddingVertical: spacing.xs, paddingHorizontal: spacing.xxs },
    previewToggleText:  { color: colors.primary, fontWeight: '600', fontSize: 14 },
    deleteButton:      { paddingVertical: spacing.xs, paddingHorizontal: spacing.xxs },
    deleteButtonText:  { color: colors.danger, fontWeight: '600', fontSize: 14 },
    editScroll:        { padding: spacing.xl, gap: spacing.lg, paddingBottom: 60 },
    titleInput:        { fontSize: 24, fontWeight: '600', color: colors.text, borderBottomWidth: 2, borderBottomColor: colors.border, paddingVertical: spacing.sm },
    tagsInput:         { fontSize: 13, color: colors.textMuted, backgroundColor: colors.surface, borderRadius: radius.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderWidth: 1, borderColor: colors.border },
    contentInput:      { fontSize: 16, color: colors.text, lineHeight: 26, minHeight: 320, backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.lg, borderWidth: 1, borderColor: colors.border },
    previewBox:        { minHeight: 320, backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.lg, borderWidth: 1, borderColor: colors.border },
    backlinkPanel:     { backgroundColor: colors.surfaceAlt, borderRadius: radius.md, padding: spacing.lg, gap: spacing.sm },
    backlinkTitle:     { fontSize: 13, fontWeight: '600', color: colors.textMuted },
    backlinkItem:      { fontSize: 14, color: colors.primary, paddingVertical: spacing.xxs },
  });

const markdownStyles = (colors: ThemeColors) => ({
  body: { color: colors.text, fontSize: 16, lineHeight: 26 },
  heading1: { color: colors.text, fontWeight: '600' as const, fontSize: 24, marginTop: spacing.sm, marginBottom: spacing.sm },
  heading2: { color: colors.text, fontWeight: '600' as const, fontSize: 20, marginTop: spacing.sm, marginBottom: spacing.sm },
  heading3: { color: colors.text, fontWeight: '600' as const, fontSize: 17, marginTop: spacing.sm, marginBottom: spacing.xs },
  link: { color: colors.primary },
  code_inline: { backgroundColor: colors.surfaceAlt, color: colors.text, borderRadius: radius.xs },
  code_block: { backgroundColor: colors.surfaceAlt, color: colors.text, borderRadius: radius.sm },
  fence: { backgroundColor: colors.surfaceAlt, color: colors.text, borderRadius: radius.sm },
  blockquote: { backgroundColor: colors.surfaceAlt, borderLeftColor: colors.primary, borderLeftWidth: 4 },
  bullet_list_icon: { color: colors.primary },
  ordered_list_icon: { color: colors.primary },
});

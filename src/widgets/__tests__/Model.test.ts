import {
    describe,
    expect,
    it
} from 'vitest';

import type {
    RenderContext,
    WidgetItem
} from '../../types';
import { DEFAULT_SETTINGS } from '../../types/Settings';
import { ModelWidget } from '../Model';

const ITEM: WidgetItem = { id: 'model', type: 'model' };
const RAW_ITEM: WidgetItem = { id: 'model', type: 'model', rawValue: true };

function makeContext(overrides: Partial<RenderContext> = {}): RenderContext {
    return { ...overrides };
}

describe('ModelWidget', () => {
    describe('render()', () => {
        it('strips parenthetical suffix from display_name', () => {
            const ctx = makeContext({ data: { model: { id: 'claude-opus-4-7[1m]', display_name: 'Opus 4.7 (1M context)' } } });
            expect(new ModelWidget().render(RAW_ITEM, ctx, DEFAULT_SETTINGS)).toBe('Opus 4.7[1m]');
        });

        it('strips parenthetical from Sonnet display_name', () => {
            const ctx = makeContext({ data: { model: { id: 'claude-sonnet-4-6', display_name: 'Sonnet 4.6 (200K context)' } } });
            expect(new ModelWidget().render(RAW_ITEM, ctx, DEFAULT_SETTINGS)).toBe('Sonnet 4.6');
        });

        it('leaves name unchanged when no parenthetical', () => {
            const ctx = makeContext({ data: { model: { id: 'claude-sonnet-4-6', display_name: 'Sonnet 4.6' } } });
            expect(new ModelWidget().render(RAW_ITEM, ctx, DEFAULT_SETTINGS)).toBe('Sonnet 4.6');
        });

        it('handles model as string (legacy)', () => {
            const ctx = makeContext({ data: { model: 'Claude Opus 4.7 (1M context)' } });
            expect(new ModelWidget().render(RAW_ITEM, ctx, DEFAULT_SETTINGS)).toBe('Claude Opus 4.7');
        });

        it('includes Model: prefix when rawValue is false', () => {
            const ctx = makeContext({ data: { model: { id: 'claude-opus-4-7[1m]', display_name: 'Opus 4.7 (1M context)' } } });
            expect(new ModelWidget().render(ITEM, ctx, DEFAULT_SETTINGS)).toBe('Model: Opus 4.7[1m]');
        });

        it('returns null when model is absent', () => {
            const ctx = makeContext({ data: {} });
            expect(new ModelWidget().render(ITEM, ctx, DEFAULT_SETTINGS)).toBeNull();
        });

        it('returns null when context.data is absent', () => {
            const ctx = makeContext();
            expect(new ModelWidget().render(ITEM, ctx, DEFAULT_SETTINGS)).toBeNull();
        });

        it('returns preview text in preview mode', () => {
            const ctx = makeContext({ isPreview: true });
            expect(new ModelWidget().render(ITEM, ctx, DEFAULT_SETTINGS)).toBe('Model: Claude');
            expect(new ModelWidget().render(RAW_ITEM, ctx, DEFAULT_SETTINGS)).toBe('Claude');
        });

        it('falls back to model id when display_name is absent', () => {
            const ctx = makeContext({ data: { model: { id: 'claude-opus-4-7[1m]' } } });
            expect(new ModelWidget().render(RAW_ITEM, ctx, DEFAULT_SETTINGS)).toBe('claude-opus-4-7[1m]');
        });
    });

    describe('name format', () => {
        const data = { model: { id: 'claude-opus-4-7[1m]', display_name: 'Opus 4.7 (1M context)' } };
        const NARROW = makeContext({ data, terminalWidth: 100 });
        const WIDE = makeContext({ data, terminalWidth: 200 });

        it('auto: full when wide, abbreviated when narrow', () => {
            const widget = new ModelWidget();
            expect(widget.render(ITEM, WIDE, DEFAULT_SETTINGS)).toBe('Model: Opus 4.7[1m]');
            expect(widget.render(ITEM, NARROW, DEFAULT_SETTINGS)).toBe('M: o4.7[1m]');
        });

        it('full: keeps the full name even when narrow', () => {
            const item: WidgetItem = { id: 'model', type: 'model', metadata: { nameFormat: 'full' } };
            expect(new ModelWidget().render(item, NARROW, DEFAULT_SETTINGS)).toBe('Model: Opus 4.7[1m]');
        });

        it('short: keeps the abbreviation even when wide (and drops the label when raw)', () => {
            const item: WidgetItem = { id: 'model', type: 'model', metadata: { nameFormat: 'short' } };
            expect(new ModelWidget().render(item, WIDE, DEFAULT_SETTINGS)).toBe('M: o4.7[1m]');

            const rawItem: WidgetItem = { id: 'model', type: 'model', rawValue: true, metadata: { nameFormat: 'short' } };
            expect(new ModelWidget().render(rawItem, WIDE, DEFAULT_SETTINGS)).toBe('o4.7[1m]');
        });

        it('cycles auto -> full -> short -> auto', () => {
            const widget = new ModelWidget();
            let item: WidgetItem | null = { id: 'model', type: 'model' };

            item = widget.handleEditorAction('cycle-name-format', item);
            expect(item?.metadata?.nameFormat).toBe('full');

            item = widget.handleEditorAction('cycle-name-format', item ?? { id: 'model', type: 'model' });
            expect(item?.metadata?.nameFormat).toBe('short');

            item = widget.handleEditorAction('cycle-name-format', item ?? { id: 'model', type: 'model' });
            expect(item?.metadata?.nameFormat).toBeUndefined();
        });
    });
});

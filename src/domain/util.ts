// UTIL · 唯一时间来源与通用纯函数
// 由 legacy/index.legacy.html 的 S2 段平移而来
import { CONFIG } from '@/domain/config'


export const UTIL = {
    pad: function (value: number): string {
      return value < 10 ? '0' + value : String(value);
    },
    dayKey: function (date: Date): string {
      return date.getFullYear() + '-' + UTIL.pad(date.getMonth() + 1) + '-' + UTIL.pad(date.getDate());
    },
    parseDayKey: function (key: string): Date {
      var parts = String(key).split('-').map(Number);
      return new Date(parts[0], parts[1] - 1, parts[2]);
    },
    isDayKey: function (key: unknown): boolean {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(key))) return false;
      return UTIL.dayKey(UTIL.parseDayKey(String(key))) === key;
    },
    addDays: function (date: Date, amount: number): Date {
      var next = new Date(date.getFullYear(), date.getMonth(), date.getDate());
      next.setDate(next.getDate() + amount);
      return next;
    },
    today: function (): string {
      return UTIL.dayKey(new Date());
    },
    nowHM: function (): string {
      var current = new Date();
      return UTIL.pad(current.getHours()) + ':' + UTIL.pad(current.getMinutes());
    },
    nowISO: function (): string {
      return new Date().toISOString();
    },
    startOfWeek: function (date: Date): Date {
      var mondayOffset = (date.getDay() + 6) % 7;
      return UTIL.addDays(date, -mondayOffset);
    },
    isoWeek: function (date: Date): string {
      var target = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
      var dayNumber = target.getUTCDay() || 7;
      target.setUTCDate(target.getUTCDate() + 4 - dayNumber);
      var yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
      var week = Math.ceil(((Number(target) - Number(yearStart)) / 86400000 + 1) / 7);
      return target.getUTCFullYear() + '-W' + UTIL.pad(week);
    },
    endOfDayISO: function (key: string): string {
      var date = UTIL.parseDayKey(key);
      date.setHours(23, 59, 59, 0);
      return date.toISOString();
    },
    truncate: function (value: unknown, limit: number): string {
      return Array.from(String(value == null ? '' : value)).slice(0, limit).join('');
    },
    charCount: function (value: unknown): number {
      return Array.from(String(value == null ? '' : value)).length;
    },
    stripNoise: function (value: unknown): string {
      return String(value == null ? '' : value).replace(/[\s\p{P}\p{S}]/gu, '');
    },
    similarity: function (left: unknown, right: unknown): number {
      var a = Array.from(String(left || '').replace(/[\s\p{P}\p{S}]/gu, '').toLowerCase());
      var b = Array.from(String(right || '').replace(/[\s\p{P}\p{S}]/gu, '').toLowerCase());
      if (!a.length || !b.length) return 0;
      if (a.join('') === b.join('')) return 1;
      if (a.length < 2 || b.length < 2) return 0;
      var counts: Record<string, number> = {};
      var overlap = 0;
      a.slice(0, -1).forEach(function (_, index) {
        var pair = a[index] + a[index + 1];
        counts[pair] = (counts[pair] || 0) + 1;
      });
      b.slice(0, -1).forEach(function (_, index) {
        var pair = b[index] + b[index + 1];
        if (counts[pair] > 0) {
          counts[pair] -= 1;
          overlap += 1;
        }
      });
      return (2 * overlap) / ((a.length - 1) + (b.length - 1));
    },
    uid: function (prefix?: string): string {
      var random: string;
      if (window.crypto && window.crypto.getRandomValues) {
        var values = new Uint32Array(2);
        window.crypto.getRandomValues(values);
        random = values[0].toString(36) + values[1].toString(36);
      } else {
        random = Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
      }
      return (prefix || 'id') + '-' + random;
    },
    fullDate: function (key: string): string {
      var date = UTIL.parseDayKey(key);
      return (date.getMonth() + 1) + ' 月 ' + date.getDate() + ' 日 · ' + CONFIG.WEEKDAY_NAMES[date.getDay()];
    },
    monthDay: function (key: string): string {
      var date = UTIL.parseDayKey(key);
      return (date.getMonth() + 1) + ' 月 ' + date.getDate() + ' 日';
    },
    nextDay: function (key: string): string {
      return UTIL.dayKey(UTIL.addDays(UTIL.parseDayKey(key), 1));
    },
    maskKey: function (value: unknown): string {
      var key = String(value == null ? '' : value);
      if (!key) return '';
      if (key.length <= 6) return key.slice(0, 2) + '…';
      return key.slice(0, 4) + '…' + key.slice(-2);
    }
  };

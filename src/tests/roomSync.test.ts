import { describe, expect, it } from 'vitest';
import { createNewGame } from '../engine/gameState';
import {
  buildRoomJoinUrl,
  generateRoomCode,
  isValidRoomCode,
  isValidSyncMessage,
  normalizeRoomCode,
  parseRoomCodeFromUrl,
  peerIdFromRoomCode,
  shouldAcceptStateUpdate,
} from '../sync/roomProtocol';

describe('Multi-Phone Room Sync Protocol', () => {
  it('generates clean unambiguous 4-character room codes', () => {
    for (let i = 0; i < 30; i++) {
      const code = generateRoomCode(4);
      expect(code).toHaveLength(4);
      expect(isValidRoomCode(code)).toBe(true);
      expect(code).not.toMatch(/[01OI]/);
    }
  });

  it('normalizes room codes and builds/parses QR join URLs cleanly', () => {
    expect(normalizeRoomCode(' k7-p2 ')).toBe('K7P2');
    expect(peerIdFromRoomCode('k7p2')).toBe('riichi-taku-room-v1-K7P2');

    const url = buildRoomJoinUrl('m4j9', 'https://taku.example.com/');
    expect(url).toBe('https://taku.example.com/?room=M4J9');
    expect(parseRoomCodeFromUrl(url)).toBe('M4J9');
    expect(parseRoomCodeFromUrl('https://taku.example.com/?room=ab')).toBeNull();
    expect(parseRoomCodeFromUrl('https://taku.example.com/')).toBeNull();
  });

  it('accepts strictly newer revisions from remote peers and rejects stale or echoed packets', () => {
    expect(shouldAcceptStateUpdate(5, 6, 'host_1', 'guest_2')).toBe(true);
    expect(shouldAcceptStateUpdate(5, 5, 'host_1', 'guest_2')).toBe(false);
    expect(shouldAcceptStateUpdate(5, 3, 'host_1', 'guest_2')).toBe(false);
    expect(shouldAcceptStateUpdate(5, 8, 'guest_2', 'guest_2')).toBe(false);
  });

  it('validates sync message payloads safely', () => {
    const game = createNewGame(['A', 'B', 'C', 'D']);
    expect(
      isValidSyncMessage({
        type: 'state_sync',
        revision: 2,
        senderId: 'host',
        state: game,
        peers: [],
      })
    ).toBe(true);

    expect(
      isValidSyncMessage({
        type: 'hello',
        peerId: 'g1',
        label: 'Mika',
        seatIndex: 1,
      })
    ).toBe(true);

    expect(isValidSyncMessage({ type: 'unknown' })).toBe(false);
    expect(isValidSyncMessage(null)).toBe(false);
    expect(isValidSyncMessage({ type: 'state_sync', revision: 'bad' })).toBe(false);
  });
});

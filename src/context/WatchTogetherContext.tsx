import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import Peer, { type DataConnection } from 'peerjs';
import * as api from '../api/tauri';
import { useApp } from './AppContext';
import type {
  WatchTogetherChatMessage,
  WatchTogetherMedia,
  WatchTogetherParticipant,
  WatchTogetherReaction,
  WatchTogetherRoomState,
  WatchTogetherSyncEvent,
} from '../types/cloudstream';
import { extractErrorMessage } from '../utils/format';
import { pickBestStreamIndex } from '../utils/stream';

export type WatchTogetherMode = 'p2p' | 'lan';

interface WatchTogetherContextValue {
  connected: boolean;
  connecting: boolean;
  mode: WatchTogetherMode | null;
  roomCode: string | null;
  inviteString: string | null;
  isHost: boolean;
  allowGuestControl: boolean;
  clientId: string;
  displayName: string;
  setDisplayName: (name: string) => void;
  participants: WatchTogetherParticipant[];
  roomMedia: WatchTogetherMedia | null;
  roomPlaying: boolean;
  roomPositionSecs: number;
  roomPlaybackRate: number;
  remoteSyncEvent: WatchTogetherSyncEvent | null;
  chatMessages: WatchTogetherChatMessage[];
  recentReactions: WatchTogetherReaction[];
  rttMs: number | null;
  error: string | null;
  createP2PRoom: (name: string, allowGuestControl: boolean) => Promise<void>;
  createLanRoom: (name: string, allowGuestControl: boolean) => Promise<void>;
  joinRoom: (codeOrWsUrl: string, name: string) => Promise<void>;
  leaveRoom: () => void;
  broadcastMedia: (media: WatchTogetherMedia) => void;
  broadcastSync: (payload: {
    action: string;
    playing: boolean;
    positionSecs: number;
    playbackRate: number;
  }) => void;
  sendChat: (text: string) => void;
  sendReaction: (emoji: string) => void;
  setGuestControl: (allow: boolean) => void;
  loadRoomMediaNow: (media: WatchTogetherMedia) => Promise<void>;
}

const WatchTogetherContext = createContext<WatchTogetherContextValue | null>(null);

const PEER_PREFIX = 'cloudstream-wt-';
const DISPLAY_NAME_KEY = 'cs_watch_together_name';
const ROOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function makeRoomCode(): string {
  let out = '';
  for (let i = 0; i < 6; i += 1) {
    out += ROOM_CHARS[Math.floor(Math.random() * ROOM_CHARS.length)];
  }
  return `CS-${out}`;
}

function makeId(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function normalizeP2PCode(input: string): string {
  const clean = input
    .trim()
    .toUpperCase()
    .replace(/^CLOUDSTREAM-WT-/, '')
    .replace(/[^A-Z0-9-]/g, '');
  if (!clean) return makeRoomCode();
  if (!clean.startsWith('CS-') && clean.length === 6) {
    return `CS-${clean}`;
  }
  return clean;
}

function loadStoredDisplayName(): string {
  try {
    const saved = localStorage.getItem(DISPLAY_NAME_KEY);
    if (saved && saved.trim()) return saved.trim();
  } catch {
    // ignore
  }
  return 'Viewer';
}

export function WatchTogetherProvider({ children }: { children: ReactNode }) {
  const { settings, startPlayback, notify } = useApp();

  const [clientId] = useState<string>(() => makeId('peer'));
  const [displayName, setDisplayNameState] = useState<string>(loadStoredDisplayName);
  const [connected, setConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [mode, setMode] = useState<WatchTogetherMode | null>(null);
  const [roomCode, setRoomCode] = useState<string | null>(null);
  const [inviteString, setInviteString] = useState<string | null>(null);
  const [isHost, setIsHost] = useState(false);
  const [allowGuestControl, setAllowGuestControlState] = useState(true);
  const [participants, setParticipants] = useState<WatchTogetherParticipant[]>([]);
  const [roomMedia, setRoomMedia] = useState<WatchTogetherMedia | null>(null);
  const [roomPlaying, setRoomPlaying] = useState(false);
  const [roomPositionSecs, setRoomPositionSecs] = useState(0);
  const [roomPlaybackRate, setRoomPlaybackRate] = useState(1);
  const [remoteSyncEvent, setRemoteSyncEvent] =
    useState<WatchTogetherSyncEvent | null>(null);
  const [chatMessages, setChatMessages] = useState<WatchTogetherChatMessage[]>([]);
  const [recentReactions, setRecentReactions] = useState<WatchTogetherReaction[]>([]);
  const [rttMs, setRttMs] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const peerRef = useRef<Peer | null>(null);
  const hostConnsRef = useRef<Map<string, DataConnection>>(new Map());
  const guestConnRef = useRef<DataConnection | null>(null);
  const syncSeqRef = useRef(0);
  const modeRef = useRef<WatchTogetherMode | null>(null);
  const isHostRef = useRef(false);
  const displayNameRef = useRef(displayName);
  displayNameRef.current = displayName;

  // Authoritative state when acting as P2P host
  const hostRoomStateRef = useRef<WatchTogetherRoomState | null>(null);

  const setDisplayName = useCallback((name: string) => {
    setDisplayNameState(name);
    try {
      localStorage.setItem(DISPLAY_NAME_KEY, name);
    } catch {
      // ignore
    }
  }, []);

  const pushChat = useCallback((msg: WatchTogetherChatMessage) => {
    setChatMessages((prev) => [...prev.slice(-99), msg]);
  }, []);

  const pushReaction = useCallback((reaction: WatchTogetherReaction) => {
    setRecentReactions((prev) => [...prev.slice(-11), reaction]);
    window.setTimeout(() => {
      setRecentReactions((prev) => prev.filter((r) => r.id !== reaction.id));
    }, 3200);
  }, []);

  const applyRoomState = useCallback(
    (st: WatchTogetherRoomState) => {
      setRoomCode(st.roomCode);
      const amHost = st.hostId === clientId;
      isHostRef.current = amHost;
      setIsHost(amHost);
      setAllowGuestControlState(st.allowGuestControl);
      setParticipants(st.participants);
      setRoomMedia(st.media);
      setRoomPlaying(st.playing);
      setRoomPositionSecs(st.positionSecs);
      setRoomPlaybackRate(st.playbackRate);
    },
    [clientId],
  );

  const cleanupTransports = useCallback(() => {
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }
    if (guestConnRef.current) {
      try {
        guestConnRef.current.close();
      } catch {
        // ignore
      }
      guestConnRef.current = null;
    }
    hostConnsRef.current.forEach((conn) => {
      try {
        conn.close();
      } catch {
        // ignore
      }
    });
    hostConnsRef.current.clear();
    if (peerRef.current) {
      try {
        peerRef.current.destroy();
      } catch {
        // ignore
      }
      peerRef.current = null;
    }
    hostRoomStateRef.current = null;
  }, []);

  const leaveRoom = useCallback(() => {
    cleanupTransports();
    modeRef.current = null;
    isHostRef.current = false;
    setConnected(false);
    setConnecting(false);
    setMode(null);
    setRoomCode(null);
    setInviteString(null);
    setIsHost(false);
    setParticipants([]);
    setRoomMedia(null);
    setRoomPlaying(false);
    setRoomPositionSecs(0);
    setRoomPlaybackRate(1);
    setRemoteSyncEvent(null);
    setChatMessages([]);
    setRecentReactions([]);
    setRttMs(null);
    setError(null);
  }, [cleanupTransports]);

  useEffect(() => {
    return () => cleanupTransports();
  }, [cleanupTransports]);

  // Send JSON payload over active transport (LAN WS or P2P)
  const sendOutbound = useCallback((payload: Record<string, unknown>) => {
    if (modeRef.current === 'lan') {
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(payload));
      }
      return;
    }

    if (modeRef.current === 'p2p') {
      if (isHostRef.current) {
        // Host processes its own outbound commands directly and relays to guests
        const pType = payload.type as string;
        const st = hostRoomStateRef.current;
        if (pType === 'sync' && st) {
          st.playing = Boolean(payload.playing);
          st.positionSecs = Number(payload.positionSecs ?? 0);
          st.playbackRate = Number(payload.playbackRate ?? 1);
          st.updatedAtMs = Number(payload.sentAtMs ?? Date.now());
          const relay = { ...payload, senderId: clientId };
          hostConnsRef.current.forEach((conn) => {
            if (conn.open) conn.send(relay);
          });
        } else if (pType === 'media' && st) {
          const media = payload.media as WatchTogetherMedia;
          st.media = media;
          st.playing = true;
          st.positionSecs = 0;
          st.updatedAtMs = Date.now();
          applyRoomState({ ...st });
          hostConnsRef.current.forEach((conn) => {
            if (conn.open) {
              conn.send({ type: 'media', senderId: clientId, media });
              conn.send({ type: 'room_state', state: st });
            }
          });
        } else if (pType === 'chat') {
          const msg: WatchTogetherChatMessage = {
            id: makeId('msg'),
            senderId: clientId,
            senderName: displayNameRef.current || 'Host',
            text: String(payload.text ?? ''),
            sentAtMs: Date.now(),
            system: false,
          };
          pushChat(msg);
          hostConnsRef.current.forEach((conn) => {
            if (conn.open) conn.send({ type: 'chat', ...msg });
          });
        } else if (pType === 'reaction') {
          const rxn: WatchTogetherReaction = {
            id: makeId('rxn'),
            senderId: clientId,
            senderName: displayNameRef.current || 'Host',
            emoji: String(payload.emoji ?? ''),
            sentAtMs: Date.now(),
          };
          pushReaction(rxn);
          hostConnsRef.current.forEach((conn) => {
            if (conn.open) conn.send({ type: 'reaction', ...rxn });
          });
        } else if (pType === 'config' && st) {
          st.allowGuestControl = Boolean(payload.allowGuestControl);
          applyRoomState({ ...st });
          hostConnsRef.current.forEach((conn) => {
            if (conn.open) conn.send({ type: 'room_state', state: st });
          });
        }
      } else {
        const conn = guestConnRef.current;
        if (conn && conn.open) {
          conn.send(payload);
        }
      }
    }
  }, [applyRoomState, clientId, pushChat, pushReaction]);

  // Handle incoming packet from LAN WS or P2P PeerJS
  const handleInboundPacket = useCallback(
    (raw: Record<string, unknown>) => {
      const msgType = String(raw.type ?? '');
      switch (msgType) {
        case 'welcome': {
          const st = raw.state as WatchTogetherRoomState | undefined;
          if (st) applyRoomState(st);
          break;
        }
        case 'room_state': {
          const st = raw.state as WatchTogetherRoomState | undefined;
          if (st) applyRoomState(st);
          break;
        }
        case 'media': {
          const media = raw.media as WatchTogetherMedia | undefined;
          if (media) {
            setRoomMedia(media);
            if (String(raw.senderId ?? '') !== clientId) {
              notify(`Host switched to "${media.title}"`, 'info');
            }
          }
          break;
        }
        case 'sync': {
          const senderId = String(raw.senderId ?? '');
          const playing = Boolean(raw.playing);
          const positionSecs = Number(raw.positionSecs ?? 0);
          const playbackRate = Number(raw.playbackRate ?? 1);
          const sentAtMs = Number(raw.sentAtMs ?? Date.now());
          const action = String(raw.action ?? 'heartbeat');

          setRoomPlaying(playing);
          setRoomPositionSecs(positionSecs);
          setRoomPlaybackRate(playbackRate);

          if (senderId !== clientId) {
            syncSeqRef.current += 1;
            setRemoteSyncEvent({
              seq: syncSeqRef.current,
              senderId,
              action,
              playing,
              positionSecs,
              playbackRate,
              sentAtMs,
            });
          }
          break;
        }
        case 'chat': {
          pushChat({
            id: String(raw.id ?? makeId('msg')),
            senderId: String(raw.senderId ?? ''),
            senderName: String(raw.senderName ?? 'Viewer'),
            text: String(raw.text ?? ''),
            sentAtMs: Number(raw.sentAtMs ?? Date.now()),
            system: Boolean(raw.system),
          });
          break;
        }
        case 'reaction': {
          pushReaction({
            id: String(raw.id ?? makeId('rxn')),
            senderId: String(raw.senderId ?? ''),
            senderName: String(raw.senderName ?? 'Viewer'),
            emoji: String(raw.emoji ?? ''),
            sentAtMs: Number(raw.sentAtMs ?? Date.now()),
          });
          break;
        }
        case 'pong': {
          const sentAt = Number(raw.sentAtMs ?? 0);
          if (sentAt > 0) {
            setRttMs(Math.max(1, Date.now() - sentAt));
          }
          break;
        }
      }
    },
    [applyRoomState, clientId, notify, pushChat, pushReaction],
  );

  // Attach LAN WebSocket transport
  const connectWebSocketTransport = useCallback(
    (
      wsUrl: string,
      cleanName: string,
      allowGuest: boolean,
      shareInvite: string,
    ): Promise<void> => {
      return new Promise((resolve, reject) => {
        let settled = false;
        const ws = new WebSocket(wsUrl);
        wsRef.current = ws;

        const timer = window.setTimeout(() => {
          if (!settled) {
            settled = true;
            try {
              ws.close();
            } catch {
              // ignore
            }
            reject(new Error('Timed out connecting to Watch Together room'));
          }
        }, 8000);

        ws.onopen = () => {
          window.clearTimeout(timer);
          modeRef.current = 'lan';
          setMode('lan');
          setConnected(true);
          setConnecting(false);
          setInviteString(shareInvite);
          setError(null);

          ws.send(
            JSON.stringify({
              type: 'hello',
              clientId,
              name: cleanName,
              allowGuestControl: allowGuest,
            }),
          );
          if (!settled) {
            settled = true;
            resolve();
          }
        };

        ws.onmessage = (ev) => {
          try {
            const parsed = JSON.parse(String(ev.data)) as Record<string, unknown>;
            handleInboundPacket(parsed);
          } catch {
            // ignore malformed frame
          }
        };

        ws.onerror = () => {
          window.clearTimeout(timer);
          const msg = 'WebSocket connection to Watch Together server failed';
          if (!settled) {
            settled = true;
            setConnecting(false);
            setError(msg);
            reject(new Error(msg));
          } else {
            setError(msg);
          }
        };

        ws.onclose = () => {
          window.clearTimeout(timer);
          if (wsRef.current === ws) {
            setConnected(false);
            wsRef.current = null;
          }
        };
      });
    },
    [clientId, handleInboundPacket],
  );

  const createLanRoom = useCallback(
    async (name: string, allowGuest: boolean) => {
      cleanupTransports();
      const cleanName = name.trim() || 'Host';
      setDisplayName(cleanName);
      setConnecting(true);
      setError(null);
      try {
        const hostInfo = await api.startWatchTogetherHost();
        setRoomCode(hostInfo.roomCode);
        await connectWebSocketTransport(
          hostInfo.localWsUrl,
          cleanName,
          allowGuest,
          hostInfo.lanWsUrl,
        );
        notify(`LAN Watch Party ${hostInfo.roomCode} started`, 'success');
      } catch (err) {
        const msg = extractErrorMessage(err);
        setConnecting(false);
        setError(msg);
        notify(msg, 'error');
      }
    },
    [cleanupTransports, connectWebSocketTransport, notify, setDisplayName],
  );

  const createP2PRoom = useCallback(
    async (name: string, allowGuest: boolean) => {
      cleanupTransports();
      const cleanName = name.trim() || 'Host';
      setDisplayName(cleanName);
      setConnecting(true);
      setError(null);

      const code = makeRoomCode();
      const peerId = `${PEER_PREFIX}${code}`;

      await new Promise<void>((resolve, reject) => {
        let settled = false;
        const peer = new Peer(peerId, {
          config: {
            iceServers: [
              { urls: 'stun:stun.l.google.com:19302' },
              { urls: 'stun:stun1.l.google.com:19302' },
            ],
          },
        });
        peerRef.current = peer;

        const timer = window.setTimeout(() => {
          if (!settled) {
            settled = true;
            cleanupTransports();
            const msg = 'Could not register P2P room with signaling server';
            setConnecting(false);
            setError(msg);
            reject(new Error(msg));
          }
        }, 12000);

        const broadcastHost = (pkt: Record<string, unknown>, excludePeerId?: string) => {
          hostConnsRef.current.forEach((c, pid) => {
            if (pid !== excludePeerId && c.open) {
              c.send(pkt);
            }
          });
        };

        peer.on('open', () => {
          window.clearTimeout(timer);
          modeRef.current = 'p2p';
          isHostRef.current = true;
          const initialState: WatchTogetherRoomState = {
            roomCode: code,
            hostId: clientId,
            allowGuestControl: allowGuest,
            media: null,
            playing: false,
            positionSecs: 0,
            playbackRate: 1,
            updatedAtMs: Date.now(),
            participants: [
              {
                id: clientId,
                name: cleanName,
                isHost: true,
                joinedAtMs: Date.now(),
              },
            ],
          };
          hostRoomStateRef.current = initialState;
          setMode('p2p');
          setConnected(true);
          setConnecting(false);
          setInviteString(code);
          applyRoomState(initialState);
          pushChat({
            id: makeId('sys'),
            senderId: 'system',
            senderName: 'System',
            text: `Party ${code} ready — share the room code with friends!`,
            sentAtMs: Date.now(),
            system: true,
          });
          notify(`Internet P2P Watch Party ${code} created`, 'success');
          if (!settled) {
            settled = true;
            resolve();
          }
        });

        peer.on('connection', (conn) => {
          let peerClientId = conn.peer;
          let peerName = 'Guest';

          conn.on('data', (raw) => {
            if (!raw || typeof raw !== 'object') return;
            const pkt = raw as Record<string, unknown>;
            const type = String(pkt.type ?? '');
            const st = hostRoomStateRef.current;
            if (!st) return;

            if (type === 'hello') {
              peerClientId = String(pkt.clientId || conn.peer);
              peerName = String(pkt.name || 'Guest').trim().slice(0, 40) || 'Guest';
              hostConnsRef.current.set(peerClientId, conn);

              const exists = st.participants.some((p) => p.id === peerClientId);
              if (!exists) {
                st.participants = [
                  ...st.participants,
                  {
                    id: peerClientId,
                    name: peerName,
                    isHost: false,
                    joinedAtMs: Date.now(),
                  },
                ];
              }
              applyRoomState({ ...st });
              conn.send({ type: 'welcome', clientId: peerClientId, state: st });
              broadcastHost({ type: 'room_state', state: st }, peerClientId);
              const joinNotice: WatchTogetherChatMessage = {
                id: makeId('sys'),
                senderId: 'system',
                senderName: 'System',
                text: `${peerName} joined the watch party`,
                sentAtMs: Date.now(),
                system: true,
              };
              pushChat(joinNotice);
              broadcastHost({ type: 'chat', ...joinNotice });
            } else if (type === 'sync') {
              if (!st.allowGuestControl) return;
              st.playing = Boolean(pkt.playing);
              st.positionSecs = Number(pkt.positionSecs ?? 0);
              st.playbackRate = Number(pkt.playbackRate ?? 1);
              st.updatedAtMs = Number(pkt.sentAtMs ?? Date.now());
              const relayed = { ...pkt, senderId: peerClientId };
              handleInboundPacket(relayed);
              broadcastHost(relayed, peerClientId);
            } else if (type === 'media') {
              if (!st.allowGuestControl) return;
              const media = pkt.media as WatchTogetherMedia;
              st.media = media;
              st.playing = true;
              st.positionSecs = 0;
              st.updatedAtMs = Date.now();
              applyRoomState({ ...st });
              handleInboundPacket({ type: 'media', senderId: peerClientId, media });
              broadcastHost({ type: 'media', senderId: peerClientId, media }, peerClientId);
              broadcastHost({ type: 'room_state', state: st });
            } else if (type === 'chat') {
              const txt = String(pkt.text ?? '').trim().slice(0, 500);
              if (!txt) return;
              const chatMsg: WatchTogetherChatMessage = {
                id: makeId('msg'),
                senderId: peerClientId,
                senderName: peerName,
                text: txt,
                sentAtMs: Date.now(),
                system: false,
              };
              pushChat(chatMsg);
              broadcastHost({ type: 'chat', ...chatMsg });
            } else if (type === 'reaction') {
              const emoji = String(pkt.emoji ?? '').trim().slice(0, 8);
              if (!emoji) return;
              const rxn: WatchTogetherReaction = {
                id: makeId('rxn'),
                senderId: peerClientId,
                senderName: peerName,
                emoji,
                sentAtMs: Date.now(),
              };
              pushReaction(rxn);
              broadcastHost({ type: 'reaction', ...rxn });
            } else if (type === 'ping') {
              if (conn.open) {
                conn.send({ type: 'pong', sentAtMs: pkt.sentAtMs });
              }
            }
          });

          conn.on('close', () => {
            hostConnsRef.current.delete(peerClientId);
            const st = hostRoomStateRef.current;
            if (!st) return;
            st.participants = st.participants.filter((p) => p.id !== peerClientId);
            applyRoomState({ ...st });
            broadcastHost({ type: 'room_state', state: st });
            const leaveNotice: WatchTogetherChatMessage = {
              id: makeId('sys'),
              senderId: 'system',
              senderName: 'System',
              text: `${peerName} left the watch party`,
              sentAtMs: Date.now(),
              system: true,
            };
            pushChat(leaveNotice);
            broadcastHost({ type: 'chat', ...leaveNotice });
          });
        });

        peer.on('error', (err) => {
          window.clearTimeout(timer);
          const msg = err?.message || 'PeerJS connection error';
          setError(msg);
          if (!settled) {
            settled = true;
            setConnecting(false);
            notify(msg, 'error');
            reject(err);
          }
        });
      });
    },
    [
      applyRoomState,
      cleanupTransports,
      clientId,
      handleInboundPacket,
      notify,
      pushChat,
      pushReaction,
      setDisplayName,
    ],
  );

  const joinRoom = useCallback(
    async (codeOrWsUrl: string, name: string) => {
      cleanupTransports();
      const cleanInput = codeOrWsUrl.trim();
      if (!cleanInput) {
        throw new Error('Enter a Room Code or WebSocket URL');
      }
      const cleanName = name.trim() || 'Guest';
      setDisplayName(cleanName);
      setConnecting(true);
      setError(null);

      // Direct LAN / WebSocket URL
      if (/^wss?:\/\//i.test(cleanInput) || /^https?:\/\//i.test(cleanInput)) {
        const wsUrl = cleanInput.replace(/^http/i, 'ws');
        try {
          await connectWebSocketTransport(wsUrl, cleanName, true, wsUrl);
          notify('Connected to LAN Watch Party', 'success');
        } catch (err) {
          const msg = extractErrorMessage(err);
          setConnecting(false);
          setError(msg);
          notify(msg, 'error');
        }
        return;
      }

      // Internet P2P room code
      const normalizedCode = normalizeP2PCode(cleanInput);
      const targetPeerId = `${PEER_PREFIX}${normalizedCode}`;

      await new Promise<void>((resolve, reject) => {
        let settled = false;
        const peer = new Peer({
          config: {
            iceServers: [
              { urls: 'stun:stun.l.google.com:19302' },
              { urls: 'stun:stun1.l.google.com:19302' },
            ],
          },
        });
        peerRef.current = peer;

        const timer = window.setTimeout(() => {
          if (!settled) {
            settled = true;
            cleanupTransports();
            const msg = `Timed out joining party ${normalizedCode}. Confirm host room is open.`;
            setConnecting(false);
            setError(msg);
            notify(msg, 'error');
            reject(new Error(msg));
          }
        }, 12000);

        peer.on('open', () => {
          const conn = peer.connect(targetPeerId, { reliable: true });
          guestConnRef.current = conn;

          conn.on('open', () => {
            window.clearTimeout(timer);
            modeRef.current = 'p2p';
            isHostRef.current = false;
            setMode('p2p');
            setConnected(true);
            setConnecting(false);
            setRoomCode(normalizedCode);
            setInviteString(normalizedCode);
            setError(null);

            conn.send({
              type: 'hello',
              clientId,
              name: cleanName,
            });
            notify(`Joined Watch Party ${normalizedCode}`, 'success');
            if (!settled) {
              settled = true;
              resolve();
            }
          });

          conn.on('data', (raw) => {
            if (raw && typeof raw === 'object') {
              handleInboundPacket(raw as Record<string, unknown>);
            }
          });

          conn.on('close', () => {
            setConnected(false);
            notify('Disconnected from watch party host', 'info');
          });
        });

        peer.on('error', (err) => {
          window.clearTimeout(timer);
          const msg = err?.message || `Unable to connect to room ${normalizedCode}`;
          setError(msg);
          if (!settled) {
            settled = true;
            setConnecting(false);
            notify(msg, 'error');
            reject(err);
          }
        });
      });
    },
    [
      cleanupTransports,
      clientId,
      connectWebSocketTransport,
      handleInboundPacket,
      notify,
      setDisplayName,
    ],
  );

  // Periodic RTT ping while connected
  useEffect(() => {
    if (!connected) return;
    const id = window.setInterval(() => {
      const sentAtMs = Date.now();
      if (modeRef.current === 'lan') {
        const ws = wsRef.current;
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'ping', sentAtMs }));
        }
      } else if (modeRef.current === 'p2p' && !isHostRef.current) {
        const conn = guestConnRef.current;
        if (conn && conn.open) {
          conn.send({ type: 'ping', sentAtMs });
        }
      }
    }, 5000);
    return () => window.clearInterval(id);
  }, [connected]);

  const broadcastMedia = useCallback(
    (media: WatchTogetherMedia) => {
      if (!connected) return;
      sendOutbound({ type: 'media', media });
    },
    [connected, sendOutbound],
  );

  const broadcastSync = useCallback(
    (payload: {
      action: string;
      playing: boolean;
      positionSecs: number;
      playbackRate: number;
    }) => {
      if (!connected) return;
      sendOutbound({
        type: 'sync',
        action: payload.action,
        playing: payload.playing,
        positionSecs: payload.positionSecs,
        playbackRate: payload.playbackRate,
        sentAtMs: Date.now(),
      });
    },
    [connected, sendOutbound],
  );

  const sendChat = useCallback(
    (text: string) => {
      if (!connected || !text.trim()) return;
      sendOutbound({ type: 'chat', text: text.trim() });
    },
    [connected, sendOutbound],
  );

  const sendReaction = useCallback(
    (emoji: string) => {
      if (!connected || !emoji.trim()) return;
      sendOutbound({ type: 'reaction', emoji: emoji.trim() });
    },
    [connected, sendOutbound],
  );

  const setGuestControl = useCallback(
    (allow: boolean) => {
      setAllowGuestControlState(allow);
      if (connected && isHostRef.current) {
        sendOutbound({ type: 'config', allowGuestControl: allow });
      }
    },
    [connected, sendOutbound],
  );

  const loadRoomMediaNow = useCallback(
    async (media: WatchTogetherMedia) => {
      try {
        const res = await api.getStreamLinks(media.apiName, media.episodeData);
        if (!res.links || res.links.length === 0) {
          notify(`No playable links found on ${media.apiName} for "${media.title}"`, 'error');
          return;
        }
        const bestIdx = pickBestStreamIndex(res.links, settings.preferredQuality || 0);
        startPlayback({
          apiName: media.apiName,
          mediaUrl: media.mediaUrl,
          title: media.title,
          posterUrl: media.posterUrl,
          episodeData: media.episodeData,
          episodeName: media.episodeName,
          season: media.season,
          episode: media.episode,
          links: res.links,
          subtitles: res.subtitles,
          selectedLinkIndex: bestIdx >= 0 ? bestIdx : 0,
          startSecs: roomPositionSecs,
        });
      } catch (err) {
        notify(extractErrorMessage(err), 'error');
      }
    },
    [notify, roomPositionSecs, settings.preferredQuality, startPlayback],
  );

  return (
    <WatchTogetherContext.Provider
      value={{
        connected,
        connecting,
        mode,
        roomCode,
        inviteString,
        isHost,
        allowGuestControl,
        clientId,
        displayName,
        setDisplayName,
        participants,
        roomMedia,
        roomPlaying,
        roomPositionSecs,
        roomPlaybackRate,
        remoteSyncEvent,
        chatMessages,
        recentReactions,
        rttMs,
        error,
        createP2PRoom,
        createLanRoom,
        joinRoom,
        leaveRoom,
        broadcastMedia,
        broadcastSync,
        sendChat,
        sendReaction,
        setGuestControl,
        loadRoomMediaNow,
      }}
    >
      {children}
    </WatchTogetherContext.Provider>
  );
}

export function useWatchTogether(): WatchTogetherContextValue {
  const ctx = useContext(WatchTogetherContext);
  if (!ctx) {
    throw new Error('useWatchTogether must be used within WatchTogetherProvider');
  }
  return ctx;
}

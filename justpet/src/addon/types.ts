/** Shapes of the add-on's panel API (`addon/petkit_local/web/api/*.py`). */

export interface MediaSlots {
  /** Short event clip (~4 s), ready at once. */
  highlight_url: string | null;
  /** The long continuous recording, once its chunks are stitched. */
  playback_url: string | null;
  /** The timelapse. */
  preview_url: string | null;
  poster_url: string | null;
  waste: string[];
  health: string[];
  /** Best still for a thumbnail. */
  snapshot_url: string | null;
  /** A recording is expected but still being assembled. */
  video_pending: boolean;
}

export interface SubEvent {
  id: number;
  event_type: number | string | null;
  ts: number;
  label: string;
  detail: boolean;
  media: MediaSlots | null;
}

export type SessionKind =
  | 'visit'
  | 'cleaning'
  | 'pet'
  | 'feeding'
  | 'drinking'
  | 'error'
  | 'motion'
  | 'system'
  | 'other'
  | string;

export interface TimelineSession {
  kind: SessionKind;
  id: number;
  related_event: string | null;
  device_id: number | null;
  device_name: string;
  ts: number;
  /** When to show it: for a visit, when the pet entered. Epoch seconds. */
  display_ts: number;
  pet_id: number | null;
  pet_manual: boolean;
  pet_name: string | null;
  pet_photo_url: string | null;
  event_type: number | string | null;
  label: string | null;
  event_kind: string | null;
  duration_sec: number | null;
  /** Grams. */
  weight: number | null;
  bits: string[];
  sub_events: SubEvent[];
  media: MediaSlots;
  /** The box's own waste analysis for a visit (T5, Urine pH Detection on). */
  analysis: LitterAnalysis | null;
}

export interface LitterAnalysis {
  urine_clumps: number;
  soft_stools: number;
  hard_stools: number;
  /** Read from the litter's colour: meaningful only on pH indicator litter. */
  ph: number | null;
  ph_readings: number[];
}

export type FilterKey =
  | 'all'
  | 'toileting'
  | 'pet'
  | 'feeding'
  | 'drinking'
  | 'cleaning'
  | 'health_alert'
  | 'fault';

export interface TimelineDay {
  date: string;
  tz_offset: number;
  counts: Record<FilterKey, number>;
  sessions: TimelineSession[];
}

export interface AddonPet {
  id: number;
  name: string;
  avatar_url: string | null;
  faces: { id: number; url: string }[];
}

/** `GET /api/timeline/{id}` -- one stored event, raw content included. */
export interface EventDetail {
  event: {
    id: number;
    event_type: number | string | null;
    event_kind: string | null;
    label: string;
    ts: number;
    device_type: string | null;
    related_event: string | null;
  };
  decoded: { key: string; label: string; raw: unknown; text: string; grade: string; note?: string | null }[];
  content: Record<string, unknown>;
}

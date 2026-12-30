export interface ElevenLabsVoice {
  voice_id: string;
  name: string;
}

export interface ElevenLabsSpeech {
  voiceId: string;
  text: string;
  modelId: string;
  settings?: {
    stability: number;
    similarity_boost?: number;
    style?: number;
    speed?: number;
    use_speaker_boost?: boolean;
  };
}

async function request(key: string, path: string, speech?: ElevenLabsSpeech) {
  if (!key) throw new Error("Set an ElevenLabs API key in Forge Settings.");
  const response = await fetch(`https://api.elevenlabs.io${path}`, {
    method: speech ? "POST" : "GET",
    redirect: "error",
    signal: AbortSignal.timeout(90_000),
    headers: {
      "xi-api-key": key,
      ...(speech && { "Content-Type": "application/json", Accept: "audio/mpeg" }),
    },
    ...(speech && {
      body: JSON.stringify({ text: speech.text, model_id: speech.modelId, voice_settings: speech.settings }),
    }),
  });
  if (!response.ok) {
    const advice = response.status === 401 || response.status === 403 ? " Check the API key and its permissions."
      : response.status === 429 ? " Check your quota or retry shortly." : "";
    throw new Error(`ElevenLabs returned HTTP ${response.status}.${advice}`);
  }
  return response;
}

export async function listElevenLabsVoices(key: string): Promise<ElevenLabsVoice[]> {
  const voices = new Map<string, ElevenLabsVoice>();
  let token: string | undefined;
  const tokens = new Set<string>();
  do {
    const query = new URLSearchParams({ page_size: "100", include_total_count: "false" });
    if (token) query.set("next_page_token", token);
    const response = await request(key, `/v2/voices?${query}`);
    const page = await response.json() as { voices: ElevenLabsVoice[]; has_more: boolean; next_page_token?: string };
    for (const { voice_id, name } of page.voices) voices.set(voice_id, { voice_id, name });
    token = page.has_more ? page.next_page_token : undefined;
    if (token && tokens.has(token)) break;
    if (token) tokens.add(token);
  } while (token);
  return [...voices.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export async function createElevenLabsSpeech(key: string, speech: ElevenLabsSpeech) {
  if (!/^[a-zA-Z0-9_-]+$/.test(speech.voiceId) || !speech.text.trim()) throw new Error("Select a voice and enter text.");
  const response = await request(key, `/v1/text-to-speech/${encodeURIComponent(speech.voiceId)}?output_format=mp3_44100_128`, speech);
  const audio = new Uint8Array(await response.arrayBuffer());
  if (!audio.length) throw new Error("ElevenLabs returned empty audio.");
  return audio;
}

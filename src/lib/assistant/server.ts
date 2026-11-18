// Un turno del asistente contra la API de Claude (solo servidor).
// Separado de la ruta para poder probarlo sin Next ni Supabase.

import type Anthropic from '@anthropic-ai/sdk';
import { ASSISTANT_MODEL, ASSISTANT_TOOLS, SYSTEM_PROMPT } from './spec';

export type AssistantMessage = Anthropic.Beta.Messages.BetaMessageParam;

export async function assistantTurn(client: Anthropic, messages: AssistantMessage[], context: string) {
  return client.beta.messages
    .stream({
      model: ASSISTANT_MODEL,
      max_tokens: 16000,
      thinking: { type: 'adaptive' },
      output_config: { effort: 'medium' },
      // Si el modelo declina por política, la API reintenta con el modelo alterno adecuado.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      // Cachea el prefijo (herramientas + sistema + conversación) entre turnos del mismo chat.
      cache_control: { type: 'ephemeral' },
      // Prompt fijo primero (se cachea); el contexto del día y de la persona va después.
      system: [
        { type: 'text', text: SYSTEM_PROMPT },
        { type: 'text', text: context },
      ],
      tools: ASSISTANT_TOOLS,
      messages,
    })
    .finalMessage();
}

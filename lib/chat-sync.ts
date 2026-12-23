import { supabase } from './supabase';
import type { Conversation } from './types';

export async function fetchCloudConversations(userId: string): Promise<Conversation[]> {
  try {
    const { data, error } = await supabase
      .from('conversations')
      .select('*')
      .eq('user_id', userId)
      .order('updated_at', { ascending: false });

    if (error) {
      console.error('Error fetching conversations:', error);
      return [];
    }

    return (data || []).map((row: any) => ({
      id: row.id,
      title: row.title,
      messages: row.messages,
      createdAt: new Date(row.created_at).getTime(),
      updatedAt: new Date(row.updated_at).getTime(),
      mode: row.mode,
      agentsEnabled: row.agents_enabled,
    }));
  } catch (err) {
    console.error('Error fetching conversations:', err);
    return [];
  }
}

export async function upsertConversation(conv: Conversation, userId: string): Promise<void> {
  try {
    const { error } = await supabase.from('conversations').upsert({
      id: conv.id,
      user_id: userId,
      title: conv.title,
      messages: conv.messages,
      mode: conv.mode,
      agents_enabled: conv.agentsEnabled,
      updated_at: new Date().toISOString(),
    });

    if (error) console.error('Error upserting conversation:', error);
  } catch (err) {
    console.error('Error upserting conversation:', err);
  }
}

export async function deleteConversation(convId: string): Promise<void> {
  try {
    const { error } = await supabase.from('conversations').delete().eq('id', convId);
    if (error) console.error('Error deleting conversation:', error);
  } catch (err) {
    console.error('Error deleting conversation:', err);
  }
}

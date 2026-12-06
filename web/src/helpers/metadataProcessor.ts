/**
 * Cards Metadata Processing
 * 
 * This module handles uploading cards metadata to the backend
 * with hash-based caching to avoid redundant uploads.
 */

import axios from 'axios';
import { configs } from '../constants';
import { getParsedIframeInfo } from './origin';
import { get, isEmpty } from 'lodash';
import { MetadataProcessingResult, setMetadataProcessingCache } from '../state/settings/reducer';
import { getState } from '../state/store';
import { dispatch } from '../state/dispatch';
import { getAllCardsAndModels, getRelevantTablesAndDetailsForSelectedDb, getAllDashboards } from 'apps'
import { fetchDatabaseFields } from '../../../apps/src/metabase/helpers/metabaseAPI';
import { sha256 } from 'js-sha256';

export interface MetadataItem {
  metadata_type: string;
  metadata_value: any;
  version: string;
  metadata_hash: string;
  database_id?: string;
}

interface MetadataRequest {
  origin: string;
  r: string;
  metadata_items: MetadataItem[];
}

/**
 * Uploads metadata items to the backend (simplified, immediate upload)
 * @param metadataItems Array of metadata items to upload
 * @returns The response from the server
 */
export async function processMetadata(metadataItems: MetadataItem[], signal?: AbortSignal): Promise<any> {
  const iframeInfo = getParsedIframeInfo()
  const metadataRequest: MetadataRequest = {
    origin: iframeInfo.origin,
    r: iframeInfo.r,
    metadata_items: metadataItems
  };

  try {
    const profile_id = getState().auth.profile_id
    if (profile_id) {
      const response = await axios.post(
        `${configs.DEEPRESEARCH_BASE_URL}/metadata`, 
        metadataRequest, { signal },
      );
      return response.data;
    }
  } catch (error) {
    console.warn('Failed to upload metadata items:', error);
    throw error;
  }
}

/**
 * Calculates metadata hash for caching purposes (simplified & faster)
 */

function calculateMetadataHashFallback(content: string) {
  return sha256(content); // `sha256` is globally available
}

async function calculateMetadataHash(metadataType: string, metadataValue: any, version: string): Promise<string> {
  // Simplified hash calculation - just hash the stringified data
  const content = JSON.stringify({ metadataType, version, metadataValue });
  try {
    const data = new TextEncoder().encode(content);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);

    return Array.from(new Uint8Array(hashBuffer))
      .map(b => b.toString(16).padStart(2, '0')).join('');
  } catch (error) {
    console.warn('Failed to calculate metadata hash using crypto API, falling back:', error);
    // Fallback to a simpler hash calculation
    return calculateMetadataHashFallback(content);
  }
  
}

async function gzipBase64(obj: any): Promise<string> {
  const json = JSON.stringify(obj);
  const enc = new TextEncoder().encode(json);
  const stream = new Blob([enc]).stream().pipeThrough(new CompressionStream('gzip'));
  const gzBytes = new Uint8Array(await new Response(stream).arrayBuffer());
  return btoa(String.fromCharCode(...gzBytes));
}

/**
 * Generates a presigned URL and object key
 */
async function generateObjectKey(metadataType: string, database_id: number, signal?: AbortSignal): Promise<{url: string, key: string}> {
  const iframeInfo = getParsedIframeInfo()
  const request = {
    origin: iframeInfo.origin,
    r: iframeInfo.r,
    metadata_type: metadataType,
    database_id: `${database_id}`
  };

  const response = await axios.post(
    `${configs.DEEPRESEARCH_BASE_URL}/metadata/generate_key`, 
    request, { signal }
  );
  
  return response.data;
}

function requireCurrentProfile(profile: string, signal?: AbortSignal) {
  signal?.throwIfAborted()
  const auth = getState().auth;
  if (!profile || !auth.is_authenticated || auth.profile_id !== profile) {
    throw new Error('The signed-in account changed. Start the request again.');
  }
}

async function processCurrentMetadata(metadataType: string, data: any, databaseId: number, profile: string, signal?: AbortSignal) {
  if (isEmpty(data)) return undefined;
  const hash = await calculateMetadataHash(metadataType, { [metadataType]: data }, '1.0');
  let metadataValue = { [metadataType]: data };
  try {
    const compressed = await gzipBase64(data);
    metadataValue = { type: 'gzip', [metadataType]: compressed };
    requireCurrentProfile(profile, signal);
    const object = await generateObjectKey(metadataType, databaseId, signal);
    requireCurrentProfile(profile, signal);
    await axios.put(object.url, compressed, { signal, headers: { 'Content-Type': 'application/octet-stream' } });
    metadataValue = { type: 'gzip_objstore', [metadataType]: { key: object.key } };
  } catch {
    // The metadata endpoint also accepts inline compressed and uncompressed content.
  }

  requireCurrentProfile(profile, signal);
  try {
    const response = await processMetadata([{
      metadata_type: metadataType, metadata_value: metadataValue, version: '2.0',
      metadata_hash: hash, database_id: String(databaseId),
    }], signal);
    return get(response, 'results[0].metadata_hash') as string | undefined;
  } catch {
    return undefined;
  }
}

export async function processAllMetadata(forceRefresh: boolean, selectedDbId: number, signal?: AbortSignal): Promise<MetadataProcessingResult> {
  if (!selectedDbId) throw new Error('No database selected for metadata processing');
  const profile = getState().auth.profile_id;
  if (!profile) throw new Error('Sign in to sync metadata');
  requireCurrentProfile(profile, signal);
  const [dbSchema, { cards }, fields, dashboards] = await Promise.all([
    getRelevantTablesAndDetailsForSelectedDb(selectedDbId, forceRefresh),
    getAllCardsAndModels(forceRefresh, selectedDbId),
    fetchDatabaseFields({ db_id: selectedDbId }),
    getAllDashboards(forceRefresh),
  ]);
  const [cardsHash, dbSchemaHash, fieldsHash, dashboardsHash] = await Promise.all([
    processCurrentMetadata('cards', cards, selectedDbId, profile, signal),
    processCurrentMetadata('dbSchema', dbSchema, selectedDbId, profile, signal),
    processCurrentMetadata('fields', fields, selectedDbId, profile, signal),
    processCurrentMetadata('dashboards', dashboards, selectedDbId, profile, signal),
  ]);

  requireCurrentProfile(profile, signal);
  const result = { cardsHash, dbSchemaHash, fieldsHash, dashboardsHash, selectedDbId };
  if (cardsHash || dbSchemaHash || fieldsHash || dashboardsHash) {
    // Used only to display the last sync status. Every request fetches current host data.
    dispatch(setMetadataProcessingCache({ dbId: selectedDbId, result }));
  }
  return result;
}

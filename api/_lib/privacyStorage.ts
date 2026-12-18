const EVIDENCE_BUCKET = 'copiloto-evidencias';
const MAX_EVIDENCE_OBJECTS_PER_ACCOUNT = 10_000;
const LIST_PAGE_SIZE = 100;

function assertSafeUserPath(path: unknown, userId: string): asserts path is string {
  if (typeof path !== 'string' || !path.startsWith(`${userId}/`)) {
    throw new Error('Caminho de evidência fora da conta solicitante.');
  }

  const segments = path.split('/');
  if (segments.some((segment) => !segment || segment === '.' || segment === '..' || segment.includes('\\'))) {
    throw new Error('Caminho de evidência inválido.');
  }
}

function assertUserId(userId: string) {
  if (typeof userId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId)) {
    throw new Error('Identificador da conta inválido para limpeza do armazenamento.');
  }
}

/**
 * Read-only inventory of registered and orphaned objects under one account folder.
 * No object is deleted here; callers can complete authorization/session checks first.
 */
export async function collectUserEvidenceStoragePaths(supabase: any, userId: string): Promise<string[]> {
  assertUserId(userId);

  const { data: evidenceRows, error: evidenceError } = await supabase
    .from('evidence_files')
    .select('storage_path')
    .eq('user_id', userId);

  if (evidenceError || !Array.isArray(evidenceRows)) {
    throw new Error('Não foi possível consultar os comprovantes vinculados à conta.');
  }

  const objectPaths = new Set<string>();
  for (const row of evidenceRows) {
    assertSafeUserPath(row?.storage_path, userId);
    objectPaths.add(row.storage_path);
  }

  const bucket = supabase.storage.from(EVIDENCE_BUCKET);
  const folders = [userId];
  const visited = new Set<string>();

  while (folders.length > 0) {
    const folder = folders.shift()!;
    if (visited.has(folder)) continue;
    visited.add(folder);
    if (visited.size > MAX_EVIDENCE_OBJECTS_PER_ACCOUNT) {
      throw new Error('O armazenamento da conta excede o limite seguro de varredura.');
    }

    let offset = 0;
    while (true) {
      const { data: entries, error: listError } = await bucket.list(folder, {
        limit: LIST_PAGE_SIZE,
        offset,
        sortBy: { column: 'name', order: 'asc' },
      });

      if (listError || !Array.isArray(entries)) {
        throw new Error('Não foi possível listar todos os comprovantes da conta.');
      }

      for (const entry of entries) {
        const name = entry?.name;
        if (typeof name !== 'string' || !name || name.includes('/') || name === '.' || name === '..' || name.includes('\\')) {
          throw new Error('O armazenamento retornou um nome de arquivo inválido.');
        }

        const path = `${folder}/${name}`;
        assertSafeUserPath(path, userId);

        if (entry.id === null) {
          folders.push(path);
        } else if (typeof entry.id === 'string' && entry.id.length > 0) {
          objectPaths.add(path);
        } else {
          throw new Error('Não foi possível distinguir arquivo de pasta no armazenamento.');
        }

        if (objectPaths.size + folders.length + visited.size > MAX_EVIDENCE_OBJECTS_PER_ACCOUNT) {
          throw new Error('A conta possui evidências demais para uma exclusão automática segura.');
        }
      }

      if (entries.length < LIST_PAGE_SIZE) break;
      offset += LIST_PAGE_SIZE;
      if (offset > MAX_EVIDENCE_OBJECTS_PER_ACCOUNT) {
        throw new Error('A paginação do armazenamento excedeu o limite seguro.');
      }
    }
  }

  return [...objectPaths];
}

/**
 * Deletes only previously inventoried UUID-folder paths, in Storage batches.
 * Any batch error aborts the account deletion.
 */
export async function removeUserEvidenceStoragePaths(supabase: any, userId: string, paths: string[]): Promise<number> {
  assertUserId(userId);
  if (!Array.isArray(paths)) throw new Error('Lista de evidências inválida.');

  const unique = [...new Set(paths)];
  for (const path of unique) assertSafeUserPath(path, userId);

  const bucket = supabase.storage.from(EVIDENCE_BUCKET);
  for (let start = 0; start < unique.length; start += LIST_PAGE_SIZE) {
    const chunk = unique.slice(start, start + LIST_PAGE_SIZE);
    const { error: removeError } = await bucket.remove(chunk);
    if (removeError) {
      throw new Error('Não foi possível remover todos os comprovantes do armazenamento.');
    }
  }

  return unique.length;
}

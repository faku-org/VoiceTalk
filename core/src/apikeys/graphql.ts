import { GraphQLError } from 'graphql'
import {
  KEY_IDS,
  KeyError,
  getKeyStore,
  type ImportResult,
  type KeyId,
  type KeyRow,
} from './store.ts'

// Registered from graphql/schema.ts. Only names and sources cross GraphQL: key values never do.
// oxlint-disable-next-line typescript/no-explicit-any
type AnyBuilder = PothosSchemaTypes.SchemaBuilder<any>

function guarded<T>(fn: () => T): T {
  try {
    return fn()
  } catch (err) {
    if (err instanceof KeyError) {
      throw new GraphQLError(err.message, {
        extensions: { code: 'INVALID_KEY' },
      })
    }
    throw err
  }
}

export function registerApiKeys(builder: AnyBuilder): void {
  const KeyIdEnum = builder.enumType('ApiKeyId', { values: KEY_IDS })
  const KeySourceEnum = builder.enumType('ApiKeySource', {
    values: ['stored', 'system', 'none'] as const,
  })
  const ImportSourceEnum = builder.enumType('ApiKeyImportSource', {
    values: ['env', 'file'] as const,
  })

  const ApiKey = builder.objectRef<KeyRow>('ApiKey').implement({
    fields: (t) => ({
      id: t.field({ type: KeyIdEnum, resolve: (k: KeyRow) => k.id }),
      // Name of the variable, never its value.
      env: t.exposeString('env'),
      source: t.field({
        type: KeySourceEnum,
        resolve: (k: KeyRow) => k.source,
      }),
      restart: t.exposeBoolean('restart'),
    }),
  })
  const ImportResultRef = builder
    .objectRef<ImportResult>('ApiKeyImportResult')
    .implement({
      fields: (t) => ({
        imported: t.field({
          type: [KeyIdEnum],
          resolve: (r: ImportResult) => r.imported,
        }),
        found: t.exposeInt('found'),
      }),
    })

  builder.queryFields((t) => ({
    apiKeys: t.field({
      type: [ApiKey],
      resolve: () => getKeyStore().rows(),
    }),
  }))

  builder.mutationFields((t) => ({
    setApiKey: t.field({
      type: [ApiKey],
      args: {
        id: t.arg({ type: KeyIdEnum, required: true }),
        value: t.arg.string(),
      },
      resolve: (_root: unknown, args: { id: KeyId; value?: string | null }) =>
        guarded(() => {
          const store = getKeyStore()
          store.set(args.id, args.value ?? null)
          return store.rows()
        }),
    }),
    importApiKeys: t.field({
      type: ImportResultRef,
      args: {
        source: t.arg({ type: ImportSourceEnum, required: true }),
        path: t.arg.string(),
      },
      resolve: (
        _root: unknown,
        args: { source: 'env' | 'file'; path?: string | null },
      ) =>
        guarded(() => {
          if (args.source === 'file') {
            if (!args.path?.trim())
              throw new KeyError('Falta la ruta del archivo')
            return getKeyStore().import({
              kind: 'file',
              path: args.path.trim(),
            })
          }
          return getKeyStore().import({ kind: 'env' })
        }),
    }),
  }))
}

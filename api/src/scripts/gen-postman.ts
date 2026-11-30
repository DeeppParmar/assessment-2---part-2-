import fs from 'fs';
import path from 'path';
import YAML from 'yaml';

const openapiPath = fs.existsSync('/app/docs/openapi.yaml')
  ? '/app/docs/openapi.yaml'
  : path.resolve(__dirname, '../../../docs/openapi.yaml');

const spec = YAML.parse(fs.readFileSync(openapiPath, 'utf8')) as {
  info: { title: string };
  paths: Record<string, Record<string, { summary?: string }>>;
};

const items = [];
for (const [route, methods] of Object.entries(spec.paths)) {
  for (const [method, meta] of Object.entries(methods)) {
    const cleanRoute = route.replace(/\{([^}]+)\}/g, ':$1');
    items.push({
      name: `${method.toUpperCase()} ${route} — ${meta.summary || ''}`.trim(),
      request: {
        method: method.toUpperCase(),
        header: [{ key: 'Authorization', value: 'Bearer {{accessToken}}' }],
        url: {
          raw: `{{baseUrl}}${cleanRoute}`,
          host: ['{{baseUrl}}'],
          path: cleanRoute.split('/').filter(Boolean),
        },
      },
    });
  }
}

const collection = {
  info: {
    name: spec.info.title,
    schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
  },
  variable: [
    { key: 'baseUrl', value: 'http://localhost:4000/api/v1' },
    { key: 'accessToken', value: '' },
  ],
  item: items,
};

process.stdout.write(JSON.stringify(collection, null, 2));

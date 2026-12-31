# Author starter content

**Type:** guide. **Task:** Add or change a prompt template under `content/starter`, and check it. **Reader:** a contributor writing starter content.

The [`@offscreen/content-packages` requirement set](../../packages/domain/content-packages/REQUIREMENTS.md) owns the format and the limits; read it before you edit. Product intent is in the [product documentation](../product/README.md).

## Prerequisites

- Dependencies installed ([run Storyhand locally](fresh-clone-bootstrap.md)). No database or service is needed.

## Steps

1. Edit the files in `content/starter`: `templates/templates.json` lists each template, and its text is `templates/<key>.md`.
   To withdraw a template, remove its entry and its file.

2. Run the unit tests of the package, which read `content/starter`.

   ```sh
   pnpm test:unit --filter=@offscreen/content-packages
   ```

## Result

The command exits 0. The API offers what the folder holds after its next start.

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| The reader refuses a file | A link, a special file or a path outside the tree | Use ordinary files inside `content/starter` |

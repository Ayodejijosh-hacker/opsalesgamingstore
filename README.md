# Opsales — Local Frontend

This is a small static frontend demo used to manage products with image/video media stored in localStorage. It provides an admin panel, drag-and-drop uploads, and a shopping cart mock.

How to try locally:

1. Open `index.html` in a browser (Chrome/Edge recommended).
2. To open the admin dashboard: click the hidden admin trigger in the bottom-right corner 5 times, enter password `Opsales`.
3. Add products using the admin form. You can drag images / video into the drop zones. Posters will be auto-generated from video if no images were provided.

Notes:
- Media uploads attempt to use anonymous hosts (file.io, anonfiles) and will fallback to data URLs stored in localStorage.
- Paste links directly into the Images / Video fields to use remote hosted files.
- The project is frontend-only. For production media hosting, integrate a server or cloud storage provider.

Next steps (recommended):
- Add server-side uploads (S3/Cloudinary) for stable media hosting.
- Add tests and linting.
- Improve poster generation to handle CORS failures and server-side generation.

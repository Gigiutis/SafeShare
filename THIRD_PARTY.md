# Bundled software

SafeShare's own code uses the MIT license. Builds include notices for third-party code in the HTML source and in the PWA's NOTICES.txt.

- PDF.js and its distributed rendering resources come from pdfjs-dist. See the included Apache-2.0, font, CMap, JPEG 2000, JBIG2 and color management notices.
- Tesseract.js and Tesseract.js-core use Apache-2.0. The English LSTM data in @tesseract.js-data/eng is distributed by Project Naptha (MIT package) from Tesseract language data (Apache-2.0). The bundle uses the integer model and a single non-SIMD LSTM core.
- DM Sans Latin is distributed by Fontsource under the SIL Open Font License 1.1.
- The browser workers and PDF runtime are compressed for local delivery. SafeShare supplies the resource bytes directly, without any CDN.
- The booking and invoice in public/ are original synthetic examples created for SafeShare. They contain invented details, reserved example domains and fictional phone numbers.

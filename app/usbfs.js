/* [plus] Big game files read straight from the USB drive.
 *
 * Copying a 700 MB CD image into memory (JS array + in-memory filesystem)
 * closed the app and even restarted the TV. Here the file becomes a node of
 * the core's Emscripten filesystem whose reads go to the drive on demand
 * (Tizen FileHandle seek + readData), with a small read-ahead cache.
 */
(function () {
   "use strict";

   var BLOCK = 512 * 1024;   /* read-ahead: CD cores ask for 2352-byte sectors */

   /* readAt(position, length) -> Uint8Array (synchronous); errno = module.ERRNO_CODES */
   function create(FS, dir, name, size, readAt, errno) {
      errno = errno || { EROFS: 69, ENODEV: 43 };
      var node = FS.createFile(dir, name, {}, true, false);
      var cacheStart = -1, cache = null;

      function fill(position, length) {
         var want = Math.max(length, BLOCK);
         if (position + want > size) want = size - position;
         cache = readAt(position, want);
         cacheStart = position;
      }

      node.contents = null;
      Object.defineProperty(node, "usedBytes", { get: function () { return size; } });

      var ops = {};
      Object.keys(node.stream_ops).forEach(function (k) { ops[k] = node.stream_ops[k]; });
      ops.read = function (stream, buffer, offset, length, position) {
         if (position >= size || length <= 0) return 0;
         if (position + length > size) length = size - position;
         var done = 0;
         while (done < length) {
            var p = position + done;
            if (!cache || p < cacheStart || p >= cacheStart + cache.length) fill(p, length - done);
            if (!cache.length) break;
            var from = p - cacheStart;
            var n = Math.min(length - done, cache.length - from);
            buffer.set(cache.subarray(from, from + n), offset + done);
            done += n;
         }
         return done;
      };
      ops.write = function () { throw new FS.ErrnoError(errno.EROFS); };   /* read only */
      ops.mmap = function () { throw new FS.ErrnoError(errno.ENODEV); };   /* callers fall back to read() */
      node.stream_ops = ops;
      return node;
   }

   /* Tizen FileHandle backed reader; handles stay open until the page reloads */
   function tizenReader(path) {
      var h = tizen.filesystem.openFile(path, "r");
      return function (position, length) {
         h.seek(position, "BEGIN");
         return h.readData(length);
      };
   }

   window.RAUsbFS = { create: create, tizenReader: tizenReader, BLOCK: BLOCK };
})();

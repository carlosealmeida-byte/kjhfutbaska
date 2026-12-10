// Fotos de jogadores (player_images). Cada troca de foto cria uma nova versão;
// a anterior fica guardada com is_current = 0 (histórico e cartas antigas).
import { nowIso } from '../../lib/ids.js';

export function imagesRepository(db) {
  return {
    current(playerId) {
      return db.get('SELECT * FROM player_images WHERE player_id = ? AND is_current = 1', [playerId]);
    },

    get(id) {
      return db.get('SELECT * FROM player_images WHERE id = ?', [id]);
    },

    history(playerId) {
      return db.all('SELECT * FROM player_images WHERE player_id = ? ORDER BY version', [playerId]);
    },

    /** Registra uma nova versão e a torna a atual. Licença e fonte são obrigatórias. */
    addVersion(img) {
      for (const k of ['player_id', 'source_id', 'source_url', 'license']) {
        if (!img[k]) throw new Error(`Imagem sem ${k}`);
      }
      return db.transaction(() => {
        const { v } = db.get('SELECT COALESCE(MAX(version), 0) AS v FROM player_images WHERE player_id = ?', [img.player_id]);
        db.run('UPDATE player_images SET is_current = 0 WHERE player_id = ? AND is_current = 1', [img.player_id]);
        const { lastInsertRowid } = db.run(
          `INSERT INTO player_images (player_id, source_id, source_url, remote_name, local_path, width, height, sha256,
             license, author, attribution, version, is_current, fetched_at, remote_sha1, license_code, license_url, mime, description_url)
           VALUES (:player_id, :source_id, :source_url, :remote_name, :local_path, :width, :height, :sha256,
             :license, :author, :attribution, :version, 1, :fetched_at, :remote_sha1, :license_code, :license_url, :mime, :description_url)`,
          {
            remote_name: null, local_path: null, width: null, height: null, sha256: null, author: null, attribution: null,
            remote_sha1: null, license_code: null, license_url: null, mime: null, description_url: null,
            ...img, version: v + 1, fetched_at: nowIso(),
          },
        );
        return this.get(lastInsertRowid);
      });
    },

    reject({ player_id, remote_name, remote_sha1 = null, reason, license = null }) {
      db.run(
        `INSERT INTO image_rejections (player_id, remote_name, remote_sha1, reason, license) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(player_id, remote_name) DO UPDATE SET remote_sha1 = excluded.remote_sha1, reason = excluded.reason,
           license = excluded.license, checked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
        [player_id, remote_name, remote_sha1, reason, license],
      );
    },

    rejection(playerId, remoteName) {
      return db.get('SELECT * FROM image_rejections WHERE player_id = ? AND remote_name = ?', [playerId, remoteName]);
    },

    rejections({ limit = 200 } = {}) {
      return db.all('SELECT * FROM image_rejections ORDER BY checked_at DESC LIMIT ?', [limit]);
    },

    counts(sport) {
      return db.get(
        `SELECT COUNT(DISTINCT i.player_id) AS with_image,
                (SELECT COUNT(*) FROM image_rejections r JOIN players p ON p.id = r.player_id WHERE p.sport = :sport) AS rejected
           FROM player_images i JOIN players p ON p.id = i.player_id WHERE p.sport = :sport AND i.is_current = 1`,
        { sport },
      );
    },
  };
}

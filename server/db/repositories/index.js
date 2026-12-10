import { catalogRepository } from './catalog.js';
import { playersRepository } from './players.js';
import { cardsRepository } from './cards.js';
import { usersRepository } from './users.js';
import { collectionRepository } from './collection.js';
import { syncRepository, settingsRepository } from './sync.js';
import { imagesRepository } from './images.js';

/** Repositórios disponíveis. Os das próximas fases entram aqui. */
export function createRepositories(db) {
  return {
    catalog: catalogRepository(db),
    players: playersRepository(db),
    cards: cardsRepository(db),
    users: usersRepository(db),
    collection: collectionRepository(db),
    sync: syncRepository(db),
    settings: settingsRepository(db),
    images: imagesRepository(db),
  };
}

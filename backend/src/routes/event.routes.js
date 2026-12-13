import { Router } from 'express';
import { bookEvent } from '../controllers/booking.controller.js';
import {
  addSeats,
  create,
  list,
  remove,
  search,
  update,
} from '../controllers/event.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorizeAdmin } from '../middleware/authorizeAdmin.js';

const router = Router();

router.get('/', list);
router.get('/search', search);
router.post('/', authenticate, authorizeAdmin, create);
router.put('/:id', authenticate, authorizeAdmin, update);
router.delete('/:id', authenticate, authorizeAdmin, remove);
router.post('/:id/book', authenticate, bookEvent);
router.post('/:id/add-seats', authenticate, authorizeAdmin, addSeats);

export default router;

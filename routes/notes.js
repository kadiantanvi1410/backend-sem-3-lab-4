const express = require('express');
const mongoose = require('mongoose');
const Note = require('../models/Note');
const appEvents = require('../events/appEvents');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

router.use(authenticate);

/**
 * Loads a note by ID and verifies that the caller owns it or holds the admin role.
 * Sends the appropriate HTTP error response and returns null if checks fail.
 */
async function findAuthorizedNote(req, res) {
  const { id } = req.params;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    res.status(400).json({ message: 'Invalid note ID' });
    return null;
  }

  const note = await Note.findById(id);
  if (!note) {
    res.status(404).json({ message: 'Note not found' });
    return null;
  }

  const isOwner = note.owner.toString() === req.user.id;
  const isAdmin = req.user.role === 'admin';

  if (!isOwner && !isAdmin) {
    appEvents.emit('security:unauthorized', {
      path: req.originalUrl,
      reason: 'Forbidden note access attempt',
      userId: req.user.id,
    });
    res.status(403).json({ message: 'Access denied: you do not own this note' });
    return null;
  }

  return note;
}

/**
 * POST /api/notes
 * Creates a new note owned by the authenticated user.
 */
router.post('/', async (req, res, next) => {
  try {
    const { title, content } = req.body || {};

    if (
      typeof title !== 'string' ||
      !title.trim() ||
      typeof content !== 'string' ||
      !content.trim()
    ) {
      return res.status(400).json({
        message: 'Both title and content are required',
      });
    }

    const note = await Note.create({
      title: title.trim(),
      content: content.trim(),
      owner: req.user.id,
    });

    appEvents.emit('note:created', {
      noteId: note._id.toString(),
      userId: req.user.id,
      username: req.user.username,
    });

    return res.status(201).json(note);
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/notes
 * Returns notes owned by the authenticated user, or all notes for admins.
 */
router.get('/', async (req, res, next) => {
  try {
    const filter = req.user.role === 'admin' ? {} : { owner: req.user.id };
    const notes = await Note.find(filter).sort({ createdAt: 1 });
    return res.status(200).json(notes);
  } catch (err) {
    return next(err);
  }
});

/**
 * PUT /api/notes/:id
 * Updates a note if the caller is the owner or an admin.
 */
router.put('/:id', async (req, res, next) => {
  try {
    const note = await findAuthorizedNote(req, res);
    if (!note) return;

    const { title, content } = req.body || {};
    const hasTitle = title !== undefined;
    const hasContent = content !== undefined;

    if (!hasTitle && !hasContent) {
      return res.status(400).json({
        message: 'Provide at least title or content to update',
      });
    }

    if (hasTitle) {
      if (typeof title !== 'string' || !title.trim()) {
        return res.status(400).json({ message: 'Title cannot be empty' });
      }
      note.title = title.trim();
    }

    if (hasContent) {
      if (typeof content !== 'string' || !content.trim()) {
        return res.status(400).json({ message: 'Content cannot be empty' });
      }
      note.content = content.trim();
    }

    await note.save();

    appEvents.emit('note:updated', {
      noteId: note._id.toString(),
      userId: req.user.id,
      username: req.user.username,
    });

    return res.status(200).json(note);
  } catch (err) {
    return next(err);
  }
});

/**
 * DELETE /api/notes/:id
 * Deletes a note if the caller is the owner or an admin.
 */
router.delete('/:id', async (req, res, next) => {
  try {
    const note = await findAuthorizedNote(req, res);
    if (!note) return;

    await note.deleteOne();

    appEvents.emit('note:deleted', {
      noteId: note._id.toString(),
      userId: req.user.id,
      username: req.user.username,
    });

    return res.status(200).json({
      message: 'Note deleted',
      id: note._id.toString(),
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;

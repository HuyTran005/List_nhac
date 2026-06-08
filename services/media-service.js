const grpc = require('@grpc/grpc-js');
const protoLoader = require('@grpc/proto-loader');
const { v4: uuidv4 } = require('uuid');
const db = require('./database');
require('dotenv').config();

const packageDefinition = protoLoader.loadSync('./protos/media.proto', {
  keepCase: true, longs: String, enums: String, defaults: true, oneofs: true
});
const mediaProto = grpc.loadPackageDefinition(packageDefinition).media;
const server = new grpc.Server();

server.addService(mediaProto.MediaService.service, {
  GetSongs: async (call, callback) => {
    try {
      let { page, limit } = call.request;
      page = page > 0 ? page : 1;
      limit = limit > 0 ? limit : 10;
      const offset = (page - 1) * limit;
      const [countRes] = await db('SONG').count('id as total');
      const total = parseInt(countRes.total);
      const totalPages = Math.ceil(total / limit);
      const dbSongs = await db('SONG').select('*').limit(limit).offset(offset);
      const items = dbSongs.map(s => ({ id: s.id, title: s.title, artist: s.artist, durationSeconds: s.duration_seconds, genre: s.genre, audioUrl: s.audio_url, createdAt: s.created_at.toISOString() }));
      callback(null, { items, pageInfo: { page, limit, total, totalPages } });
    } catch (err) { callback({ code: grpc.status.INTERNAL, details: err.message }); }
  },
  GetSong: async (call, callback) => {
    try {
      const s = await db('SONG').where({ id: call.request.id }).first();
      if (!s) return callback({ code: grpc.status.NOT_FOUND, details: "Không tìm thấy bài hát" });
      callback(null, { id: s.id, title: s.title, artist: s.artist, durationSeconds: s.duration_seconds, genre: s.genre, audioUrl: s.audio_url, createdAt: s.created_at.toISOString() });
    } catch (err) { callback({ code: grpc.status.INTERNAL, details: err.message }); }
  },
  CreatePlaylist: async (call, callback) => {
    try {
      const { userId, name, description, isPublic } = call.request;
      const id = uuidv4();
      const [p] = await db('PLAYLIST').insert({ id, user_id: userId, name, description, is_public: isPublic }).returning('*');
      callback(null, { id: p.id, userId: p.user_id, name: p.name, description: p.description || '', isPublic: p.is_public, createdAt: p.created_at.toISOString() });
    } catch (err) { callback({ code: grpc.status.INTERNAL, details: err.message }); }
  },
  GetMyPlaylists: async (call, callback) => {
    try {
      const playlists = await db('PLAYLIST').where({ user_id: call.request.userId });
      callback(null, { items: playlists.map(p => ({ id: p.id, userId: p.user_id, name: p.name, description: p.description || '', isPublic: p.is_public, createdAt: p.created_at.toISOString() })) });
    } catch (err) { callback({ code: grpc.status.INTERNAL, details: err.message }); }
  },
  GetPlaylist: async (call, callback) => {
    try {
      const { id, userId } = call.request;
      const p = await db('PLAYLIST').where({ id }).first();
      if (!p) return callback({ code: grpc.status.NOT_FOUND, details: "Không thấy playlist" });
      if (!p.is_public && p.user_id !== userId) return callback({ code: grpc.status.PERMISSION_DENIED, details: "Đây là playlist riêng tư" });
      const dbSongs = await db('PLAYLIST_SONG')
        .join('SONG', 'PLAYLIST_SONG.song_id', '=', 'SONG.id')
        .where({ playlist_id: id })
        .orderBy('order_number', 'asc')
        .select('SONG.*');
      const songs = dbSongs.map(s => ({ id: s.id, title: s.title, artist: s.artist, durationSeconds: s.duration_seconds, genre: s.genre, audioUrl: s.audio_url, createdAt: s.created_at.toISOString() }));
      callback(null, { id: p.id, userId: p.user_id, name: p.name, description: p.description || '', isPublic: p.is_public, createdAt: p.created_at.toISOString(), songs });
    } catch (err) { callback({ code: grpc.status.INTERNAL, details: err.message }); }
  },
  UpdatePlaylist: async (call, callback) => {
    try {
      const { id, userId, name, description, isPublic, hasName, hasDescription, hasIsPublic } = call.request;
      const p = await db('PLAYLIST').where({ id }).first();
      if (!p) return callback({ code: grpc.status.NOT_FOUND, details: "Không thấy playlist" });
      if (p.user_id !== userId) return callback({ code: grpc.status.PERMISSION_DENIED, details: "Không có quyền sửa" });
      const updateData = {};
      if (hasName) updateData.name = name;
      if (hasDescription) updateData.description = description;
      if (hasIsPublic) updateData.is_public = isPublic;
      const [updated] = await db('PLAYLIST').where({ id }).update(updateData).returning('*');
      callback(null, { id: updated.id, userId: updated.user_id, name: updated.name, description: updated.description || '', isPublic: updated.is_public, createdAt: updated.created_at.toISOString() });
    } catch (err) { callback({ code: grpc.status.INTERNAL, details: err.message }); }
  },
  DeletePlaylist: async (call, callback) => {
    try {
      const deleted = await db('PLAYLIST').where({ id: call.request.id }).del();
      callback(null, { success: deleted > 0 });
    } catch (err) { callback({ code: grpc.status.INTERNAL, details: err.message }); }
  },
  AddSongToPlaylist: async (call, callback) => {
    try {
      const { playlistId, songId, userId } = call.request;
      const p = await db('PLAYLIST').where({ id: playlistId }).first();
      if (!p) return callback({ code: grpc.status.NOT_FOUND, details: "Không thấy bài hát" });
      if (p.user_id !== userId) return callback({ code: grpc.status.PERMISSION_DENIED, details: "Không có quyền sở hữu" });
      const [countRes] = await db('PLAYLIST_SONG').where({ playlist_id: playlistId }).count('song_id as total');
      const nextOrder = parseInt(countRes.total) + 1;
      await db('PLAYLIST_SONG').insert({ playlist_id: playlistId, song_id: songId, order_number: nextOrder });
      const dbSongs = await db('PLAYLIST_SONG').join('SONG', 'PLAYLIST_SONG.song_id', '=', 'SONG.id').where({ playlist_id: playlistId }).select('SONG.*');
      callback(null, { id: p.id, userId: p.user_id, name: p.name, description: p.description || '', isPublic: p.is_public, createdAt: p.created_at.toISOString(), songs: dbSongs.map(s => ({ id: s.id, title: s.title, artist: s.artist, durationSeconds: s.duration_seconds, genre: s.genre, audioUrl: s.audio_url, createdAt: s.created_at.toISOString() })) });
    } catch (err) { callback({ code: grpc.status.INTERNAL, details: err.message }); }
  },
  RemoveSongFromPlaylist: async (call, callback) => {
    try {
      const { playlistId, songId, userId } = call.request;
      const p = await db('PLAYLIST').where({ id: playlistId }).first();
      if (p.user_id !== userId) return callback({ code: grpc.status.PERMISSION_DENIED, details: "Không có quyền sửa đổi" });
      await db('PLAYLIST_SONG').where({ playlist_id: playlistId, song_id: songId }).del();
      const dbSongs = await db('PLAYLIST_SONG').join('SONG', 'PLAYLIST_SONG.song_id', '=', 'SONG.id').where({ playlist_id: playlistId }).select('SONG.*');
      callback(null, { id: p.id, userId: p.user_id, name: p.name, description: p.description || '', isPublic: p.is_public, createdAt: p.created_at.toISOString(), songs: dbSongs.map(s => ({ id: s.id, title: s.title, artist: s.artist, durationSeconds: s.duration_seconds, genre: s.genre, audioUrl: s.audio_url, createdAt: s.created_at.toISOString() })) });
    } catch (err) { callback({ code: grpc.status.INTERNAL, details: err.message }); }
  }
});

server.bindAsync('127.0.0.1:50052', grpc.ServerCredentials.createInsecure(), (err, port) => {
  if (err) console.error(err);
  else { console.log(`[Media Service] gRPC chạy tại cổng: ${port}`); server.start(); }
});

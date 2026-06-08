const grpc = require('@grpc/grpc-js');
const protoLoader = require('@grpc/proto-loader');
const { v4: uuidv4 } = require('uuid');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('./database');
require('dotenv').config();

const packageDefinition = protoLoader.loadSync('./protos/user.proto', {
  keepCase: true, longs: String, enums: String, defaults: true, oneofs: true
});
const userProto = grpc.loadPackageDefinition(packageDefinition).user;
const server = new grpc.Server();

server.addService(userProto.UserService.service, {
  Register: async (call, callback) => {
    try {
      const { fullName, email, password } = call.request;
      const existing = await db('USER').where({ email }).first();
      if (existing) return callback({ code: grpc.status.ALREADY_EXISTS, details: "Email đã tồn tại" });
      const id = uuidv4();
      const password_hash = await bcrypt.hash(password, 10);
      const [newUser] = await db('USER').insert({ id, full_name: fullName, email, password_hash }).returning('*');
      const token = jwt.sign({ userId: id }, process.env.JWT_SECRET, { expiresIn: '1d' });
      callback(null, { user: { id: newUser.id, fullName: newUser.full_name, email: newUser.email, createdAt: newUser.created_at.toISOString() }, token });
    } catch (err) { callback({ code: grpc.status.INTERNAL, details: err.message }); }
  },
  Login: async (call, callback) => {
    try {
      const { email, password } = call.request;
      const user = await db('USER').where({ email }).first();
      if (!user) return callback({ code: grpc.status.NOT_FOUND, details: "Sai email hoặc mật khẩu" });
      const valid = await bcrypt.compare(password, user.password_hash);
      if (!valid) return callback({ code: grpc.status.INVALID_ARGUMENT, details: "Sai email hoặc mật khẩu" });
      const token = jwt.sign({ userId: user.id }, process.env.JWT_SECRET, { expiresIn: '1d' });
      callback(null, { user: { id: user.id, fullName: user.full_name, email: user.email, createdAt: user.created_at.toISOString() }, token });
    } catch (err) { callback({ code: grpc.status.INTERNAL, details: err.message }); }
  },
  GetMe: async (call, callback) => {
    try {
      const { token } = call.request;
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      const user = await db('USER').where({ id: decoded.userId }).first();
      if (!user) return callback({ code: grpc.status.NOT_FOUND, details: "Không tìm thấy người dùng" });
      callback(null, { id: user.id, fullName: user.full_name, email: user.email, createdAt: user.created_at.toISOString() });
    } catch (err) { callback({ code: grpc.status.UNAUTHENTICATED, details: "Token không hợp lệ" }); }
  }
});

server.bindAsync('127.0.0.1:50051', grpc.ServerCredentials.createInsecure(), (err, port) => {
  if (err) console.error(err);
  else { console.log(`[User Service] gRPC chạy tại cổng: ${port}`); server.start(); }
});

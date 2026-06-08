require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { ApolloServer } = require('@apollo/server');
const { expressMiddleware } = require('@apollo/server/express4');
const grpc = require('@grpc/grpc-js');
const protoLoader = require('@grpc/proto-loader');
const typeDefs = require('./schema');

// Khởi tạo Client gRPC kết nối tới các dịch vụ con
const userDef = protoLoader.loadSync('./protos/user.proto', { keepCase: true });
const mediaDef = protoLoader.loadSync('./protos/media.proto', { keepCase: true });
const userClient = new (grpc.loadPackageDefinition(userDef).user.UserService)('127.0.0.1:50051', grpc.credentials.createInsecure());
const mediaClient = new (grpc.loadPackageDefinition(mediaDef).media.MediaService)('127.0.0.1:50052', grpc.credentials.createInsecure());

// Hàm trợ giúp chuyển đổi gRPC callback thành Promise dễ đọc
const callGrpc = (clientFunc, request) => new Promise((res, rej) => {
  clientFunc(request, (err, response) => err ? rej(err) : res(response));
});

const resolvers = {
  Query: {
    me: async (_, __, context) => {
      if (!context.user) return null;
      return context.user;
    },
    songs: async (_, { page, limit }) => {
      return callGrpc(mediaClient.GetSongs.bind(mediaClient), { page: page || 1, limit: limit || 10 });
    },
    song: async (_, { id }) => {
      return callGrpc(mediaClient.GetSong.bind(mediaClient), { id });
    },
    myPlaylists: async (_, __, context) => {
      if (!context.user) throw new Error("Chưa xác thực đăng nhập");
      const res = await callGrpc(mediaClient.GetMyPlaylists.bind(mediaClient), { userId: context.user.id });
      return res.items || [];
    },
    playlist: async (_, { id }, context) => {
      const userId = context.user ? context.user.id : "";
      return callGrpc(mediaClient.GetPlaylist.bind(mediaClient), { id, userId });
    }
  },
  Mutation: {
    register: async (_, args) => callGrpc(userClient.Register.bind(userClient), args),
    login: async (_, args) => callGrpc(userClient.Login.bind(userClient), args),
    logout: () => true,
    createPlaylist: async (_, args, context) => {
      if (!context.user) throw new Error("Yêu cầu đăng nhập");
      return callGrpc(mediaClient.CreatePlaylist.bind(mediaClient), { userId: context.user.id, ...args });
    },
    updatePlaylist: async (_, { id, name, description, isPublic }, context) => {
      if (!context.user) throw new Error("Yêu cầu đăng nhập");
      return callGrpc(mediaClient.UpdatePlaylist.bind(mediaClient), { id, userId: context.user.id, name, description, isPublic, hasName: !!name, hasDescription: !!description, hasIsPublic: isPublic !== undefined });
    },
    deletePlaylist: async (_, { id }) => {
      const res = await callGrpc(mediaClient.DeletePlaylist.bind(mediaClient), { id });
      return res.success;
    },
    addSongToPlaylist: async (_, args, context) => {
      if (!context.user) throw new Error("Yêu cầu đăng nhập");
      return callGrpc(mediaClient.AddSongToPlaylist.bind(mediaClient), { userId: context.user.id, ...args });
    },
    removeSongFromPlaylist: async (_, args, context) => {
      if (!context.user) throw new Error("Yêu cầu đăng nhập");
      return callGrpc(mediaClient.RemoveSongFromPlaylist.bind(mediaClient), { userId: context.user.id, ...args });
    }
  }
};

async function startServer() {
  const app = express();
  app.use(cors(), express.json());
  const server = new ApolloServer({ typeDefs, resolvers });
  await server.start();
  app.use('/graphql', expressMiddleware(server, {
    context: async ({ req }) => {
      const authHeader = req.headers.authorization || '';
      if (authHeader.startsWith('Bearer ')) {
        const token = authHeader.substring(7);
        try {
          const user = await callGrpc(userClient.GetMe.bind(userClient), { token });
          return { user };
        } catch (e) { /* Token hết hạn hoặc sai */ }
      }
      return { user: null };
    }
  }));
  const PORT = process.env.PORT || 23349;
  app.listen(PORT, () => {
    console.log(`[API Gateway] GraphQL Server running at: http://localhost:${PORT}/graphql`);
  });
}
startServer();

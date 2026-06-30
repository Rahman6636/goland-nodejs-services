import path from 'node:path';
import fs from 'node:fs';

import grpc from '@grpc/grpc-js';
import protoLoader from '@grpc/proto-loader';

// Address of the Go auth-service inside Docker Compose.
const authServiceAddress = process.env.AUTH_SERVICE_GRPC_ADDR || 'localhost:50051';

// The app can run from different working directories, so we check both paths.
const protoPathCandidates = [
    path.resolve(process.cwd(), '../proto/auth/v1/auth.proto'),
    path.resolve(process.cwd(), 'proto/auth/v1/auth.proto')
];

const protoPath = protoPathCandidates.find((candidate) => fs.existsSync(candidate));

if (!protoPath) {
    throw new Error('auth.proto not found');
}

// Load the .proto contract dynamically for the JavaScript gRPC client.
const packageDefinition = protoLoader.loadSync(protoPath, {
    keepCase: true,
    longs: String,
    enums: String,
    defaults: true,
    oneofs: true
});

const proto = grpc.loadPackageDefinition(packageDefinition).auth.v1;

// createInsecure is acceptable here because services talk inside local Docker.
const client = new proto.AuthService(
    authServiceAddress,
    grpc.credentials.createInsecure()
);

// Wrap gRPC callback API into a Promise so routes can use async/await.
export function validateAccessToken(accessToken) {
    return new Promise((resolve, reject) => {
        client.ValidateAccessToken(
            { access_token: accessToken },
            (error, response) => {
                if (error) {
                    reject(error);
                    return;
                }

                resolve(response);
            }
        );
    });
}

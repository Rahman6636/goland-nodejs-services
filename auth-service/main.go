package main

import (
	"context"
	"encoding/json"
	"log"
	"net"
	"net/http"
	"os"

	"github.com/golang-jwt/jwt/v5"
	"google.golang.org/grpc"

	authpb "auth-service/gen/authpb"
)

// authServer implements the gRPC service generated from auth.proto.
type authServer struct {
	authpb.UnimplementedAuthServiceServer
}

func main() {
	// HTTP is used for health checks, gRPC is used by user-service.
	httpPort := getEnv("PORT", "8080")
	grpcPort := getEnv("GRPC_PORT", "50051")

	// Run HTTP server in a goroutine so gRPC can run in the main goroutine.
	go startHTTPServer(httpPort)

	startGRPCServer(grpcPort)
}

// startHTTPServer exposes /health for quick service checks.
func startHTTPServer(port string) {
	http.HandleFunc("/health", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")

		json.NewEncoder(w).Encode(map[string]string{
			"status":  "ok",
			"service": "auth-service",
		})
	})

	log.Println("auth-service HTTP is running on port " + port)

	err := http.ListenAndServe(":"+port, nil)
	if err != nil {
		log.Fatal(err)
	}
}

// startGRPCServer listens for token validation calls from user-service.
func startGRPCServer(port string) {
	listener, err := net.Listen("tcp", ":"+port)
	if err != nil {
		log.Fatal(err)
	}

	server := grpc.NewServer()

	authpb.RegisterAuthServiceServer(server, &authServer{})

	log.Println("auth-service gRPC is running on port " + port)

	err = server.Serve(listener)
	if err != nil {
		log.Fatal(err)
	}
}

// ValidateAccessToken checks JWT signature, expiration and token type.
func (s *authServer) ValidateAccessToken(
	ctx context.Context,
	req *authpb.ValidateAccessTokenRequest,
) (*authpb.ValidateAccessTokenResponse, error) {
	// JWT_SECRET must match the secret used by user-service.
	secret := getEnv("JWT_SECRET", "dev-secret")

	token, err := jwt.Parse(req.AccessToken, func(token *jwt.Token) (interface{}, error) {
		return []byte(secret), nil
	})

	if err != nil || !token.Valid {
		return &authpb.ValidateAccessTokenResponse{
			Valid: false,
			Error: "invalid access token",
		}, nil
	}

	claims, ok := token.Claims.(jwt.MapClaims)
	if !ok {
		return &authpb.ValidateAccessTokenResponse{
			Valid: false,
			Error: "invalid token claims",
		}, nil
	}

	if claims["type"] != "access" {
		return &authpb.ValidateAccessTokenResponse{
			Valid: false,
			Error: "token is not access token",
		}, nil
	}

	userID, _ := claims["sub"].(string)
	role, _ := claims["role"].(string)

	// gRPC returns user identity back to user-service.
	return &authpb.ValidateAccessTokenResponse{
		Valid:  true,
		UserId: userID,
		Role:   role,
	}, nil
}

// getEnv reads Docker environment variables and falls back to local defaults.
func getEnv(key string, fallback string) string {
	value := os.Getenv(key)
	if value == "" {
		return fallback
	}

	return value
}

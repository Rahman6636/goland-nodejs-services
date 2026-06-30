FROM golang:1.26-alpine

WORKDIR /app

# Copy Go module file first to cache dependency download.
COPY go.mod ./
RUN go mod download

# Copy source code and generated gRPC files.
COPY . .

RUN go build -o auth-service .

EXPOSE 8080

# Start the compiled Go service.
CMD ["./auth-service"]

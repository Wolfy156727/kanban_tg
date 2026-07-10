import paramiko

hostname = "195.43.142.246"
username = "root"
password = "UsDc71gP4l"

def test_backend():
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(hostname, username=username, password=password)
    
    # Test public route
    print("--- Testing POST /api/v1/auth/login ---")
    stdin, stdout, stderr = client.exec_command("curl -v -X POST http://localhost:3001/api/v1/auth/login")
    print(stderr.read().decode('utf-8'))
    print(stdout.read().decode('utf-8'))
    
    # Test health check
    print("--- Testing GET /health ---")
    stdin, stdout, stderr = client.exec_command("curl -v http://localhost:3001/health")
    print(stderr.read().decode('utf-8'))
    print(stdout.read().decode('utf-8'))
    
    client.close()

if __name__ == "__main__":
    test_backend()

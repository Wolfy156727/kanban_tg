import paramiko

hostname = "45.8.230.12"
username = "root"
password = "Itg5DkBz7z"

nginx_config = """
server {
    listen 80;
    server_name 45.8.230.12.nip.io 45-8-230-12.sslip.io;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl;
    server_name 45.8.230.12.nip.io 45-8-230-12.sslip.io;

    ssl_certificate /etc/letsencrypt/live/45.8.230.12.nip.io/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/45.8.230.12.nip.io/privkey.pem;
    include /etc/letsencrypt/options-ssl-nginx.conf;
    ssl_dhparam /etc/letsencrypt/ssl-dhparams.pem;

    location /miniappkanban/ {
        proxy_pass http://127.0.0.1:3001/;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    location /miniappkanban {
        return 301 /miniappkanban/;
    }
}
"""

def update_nginx():
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(hostname, username=username, password=password)
    
    # Write config to a temporary file on the server
    stdin, stdout, stderr = client.exec_command("cat > /etc/nginx/sites-available/tg-task << 'EOF'\n" + nginx_config + "\nEOF")
    print(stderr.read().decode())
    
    # Enable the site and restart nginx
    commands = [
        "ln -sf /etc/nginx/sites-available/tg-task /etc/nginx/sites-enabled/tg-task",
        "nginx -t",
        "systemctl restart nginx"
    ]
    
    for cmd in commands:
        print(f"\n--- EXECUTING: {cmd} ---")
        stdin, stdout, stderr = client.exec_command(cmd)
        out = stdout.read().decode()
        err = stderr.read().decode()
        if out: print(out)
        if err: print(f"ERROR: {err}")
    
    client.close()

if __name__ == "__main__":
    update_nginx()

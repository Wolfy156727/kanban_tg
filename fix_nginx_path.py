import paramiko

hostname = "195.43.142.246"
username = "root"
password = "UsDc71gP4l" # Updated password

def fix_nginx_path():
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(hostname, username=username, password=password)
    
    nginx_conf = """
server {
    server_name 195-43-142-246.sslip.io;

    client_max_body_size 20m;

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

    location / {
        proxy_pass http://127.0.0.1:8000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    listen 443 ssl; # managed by Certbot
    ssl_certificate /etc/letsencrypt/live/195-43-142-246.sslip.io/fullchain.pem; # managed by Certbot
    ssl_certificate_key /etc/letsencrypt/live/195-43-142-246.sslip.io/privkey.pem; # managed by Certbot
    include /etc/letsencrypt/options-ssl-nginx.conf; # managed by Certbot
    ssl_dhparam /etc/letsencrypt/ssl-dhparams.pem; # managed by Certbot

}
server {
    if ($host = 195-43-142-246.sslip.io) {
        return 301 https://$host$request_uri;
    } # managed by Certbot


    listen 80;
    server_name 195-43-142-246.sslip.io;
    return 404; # managed by Certbot
}
"""
    # Write to a temp file and move it
    with open("new_nginx.conf", "w") as f:
        f.write(nginx_conf)
        
    sftp = client.open_sftp()
    sftp.put("new_nginx.conf", "/etc/nginx/sites-available/gq-logistics")
    sftp.close()
    
    client.exec_command("nginx -t && systemctl reload nginx")
    client.close()
    print("Nginx configuration fixed to use /miniappkanban.")

if __name__ == "__main__":
    fix_nginx_path()
